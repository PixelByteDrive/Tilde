import {
  addFilter,
  attachments,
  changeStatus,
  conversations,
  customerIdentities,
  customers,
  events,
  getConversation,
  heldMessages,
  listHeld,
  mailboxes,
  messages,
  releaseHeld,
  setFilterMode,
  unreadConversationIds,
  createAgent,
} from '@tilde/db';
import { deriveKey, diskStorage } from '@tilde/storage';
import { accountMark, replyAddress } from '@tilde/threading';
import type { InboundMessage } from '@tilde/transports';
import { eq } from 'drizzle-orm';
import { ImapFlow } from 'imapflow';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { ingestMessage } from './incoming';
import { connectMailbox, openTransport, saveCredentials } from '@tilde/mailboxes';
import { startIngest, syncMailbox } from './ingest';

const secretKey = 'test-secret-key-that-is-long-enough-for-hmac';
let test: TestDb;
let root: string;

beforeAll(async () => {
  test = await createTestDb();
  root = await mkdtemp(join(tmpdir(), 'tilde-ingest-'));
});
afterAll(async () => {
  await test?.drop();
  if (root) await rm(root, { recursive: true, force: true });
});

const deps = () => ({ db: test.db, storage: diskStorage(root), secretKey });
const newId = () => `<${randomUUID()}@example.org>`;
const person = () => `${randomUUID()}@example.org`;

async function createMailbox() {
  const address = `${randomUUID()}@example.com`;
  const local = { host: '127.0.0.1', security: 'none' as const };
  const credentialsRef = await saveCredentials(diskStorage(root), secretKey, {
    imap: { ...local, port: 3143, auth: { user: address, password: 'x' } },
    smtp: { ...local, port: 1026 },
  });
  const [mailbox] = await test.db
    .insert(mailboxes)
    .values({ address, transportType: 'smtp-imap', credentialsRef })
    .returning();
  return mailbox!;
}

function mime(headers: Record<string, string>, body = 'Help!') {
  const lines = Object.entries(headers).map(([name, value]) => `${name}: ${value}`);
  return Buffer.from(`${lines.join('\r\n')}\r\n\r\n${body}\r\n`);
}

const inbound = (raw: Buffer, oversized = false): InboundMessage => ({
  providerMessageId: '1',
  receivedAt: new Date(),
  raw,
  oversized,
});

const conversationsOf = (mailboxId: number) =>
  test.db
    .select()
    .from(conversations)
    .where(eq(conversations.mailboxId, mailboxId))
    .orderBy(conversations.id);

describe('ingestMessage', () => {
  it('never files a password link as a ticket', async () => {
    const mailbox = await createMailbox();
    const to = person();
    const secret = deriveKey(secretKey, 'threading').toString('hex');
    const mail = (mark: string) =>
      inbound(
        mime({
          From: mailbox.address,
          To: to,
          Subject: 'Reset your Tilde password',
          'Message-ID': newId(),
          'X-Tilde-Account': mark,
        }),
      );

    const copy = mail(accountMark(to, secret));
    await expect(ingestMessage(deps(), mailbox, copy, 'live-sent')).resolves.toBeNull();
    expect(await conversationsOf(mailbox.id)).toEqual([]);
    // A made-up mark hides nothing.
    await ingestMessage(deps(), mailbox, mail('forged'), 'live-sent');
    expect(await conversationsOf(mailbox.id)).toHaveLength(1);
  });

  it('opens a ticket once, and reopens it for a reply', async () => {
    const mailbox = await createMailbox();
    const from = person();
    const id = newId();
    const first = inbound(
      mime({
        From: `Ada Lovelace <${from.toUpperCase()}>`,
        To: mailbox.address,
        Cc: 'bob@example.org',
        Subject: 'Broken',
        'Message-ID': id,
      }),
    );

    const stored = await ingestMessage(deps(), mailbox, first);
    await expect(ingestMessage(deps(), mailbox, first)).resolves.toBeNull();

    const conversation = await getConversation(test.db, stored!.conversationId);
    expect(conversation).toMatchObject({ subject: 'Broken', status: 'open' });
    expect(conversation!.messages).toMatchObject([{ direction: 'inbound', bodyText: 'Help!' }]);
    expect(conversation!.participants.map((p) => p.address).sort()).toEqual(
      ['bob@example.org', from].sort(),
    );
    const [customer] = await test.db
      .select()
      .from(customers)
      .where(eq(customers.primaryEmail, from));
    expect(customer!.name).toBe('Ada Lovelace');
    await expect(diskStorage(root).get(conversation!.messages[0]!.rawMimeRef!)).resolves.toEqual(
      first.raw,
    );

    await changeStatus(test.db, stored!.conversationId, { type: 'close' });
    const outOfOffice = mime({
      From: from,
      'In-Reply-To': id,
      'Auto-Submitted': 'auto-replied',
      'Message-ID': newId(),
    });
    await ingestMessage(deps(), mailbox, inbound(outOfOffice));
    expect(await conversationsOf(mailbox.id)).toMatchObject([{ status: 'closed' }]);

    await ingestMessage(
      deps(),
      mailbox,
      inbound(mime({ From: from, References: id, 'Message-ID': newId() })),
    );
    expect(await conversationsOf(mailbox.id)).toMatchObject([{ status: 'open' }]);
    const written = await test.db.select().from(events);
    expect(
      written.filter((e) => e.payload.conversationId === stored!.conversationId).map((e) => e.type),
    ).toEqual([
      'conversation.created',
      'message.inbound',
      // Closed here, then the out-of-office arrives and leaves it closed.
      'conversation.status_changed',
      'message.inbound',
      // The real reply opens it.
      'conversation.status_changed',
      'message.inbound',
    ]);
  });

  it('synthesizes a Message-ID, and follows a merged customer through an alias', async () => {
    const mailbox = await createMailbox();
    const [kept] = await test.db.insert(customers).values({ primaryEmail: person() }).returning();
    const [old] = await test.db
      .insert(customers)
      .values({ primaryEmail: person(), mergedIntoId: kept!.id })
      .returning();
    const alias = person();
    await test.db.insert(customerIdentities).values({ customerId: old!.id, email: alias });

    const message = inbound(mime({ From: alias, Subject: 'No id' }));
    const stored = await ingestMessage(deps(), mailbox, message);
    await expect(ingestMessage(deps(), mailbox, message)).resolves.toBeNull();
    const conversation = await getConversation(test.db, stored!.conversationId);
    expect(conversation!.customerId).toBe(kept!.id);
  });

  it('follows a signed reply address, unless it names no conversation', async () => {
    const mailbox = await createMailbox();
    const secret = deriveKey(secretKey, 'threading').toString('hex');
    const from = person();
    const first = await ingestMessage(deps(), mailbox, inbound(mime({ From: from })));
    const reply = (conversationId: number) =>
      inbound(
        mime({
          From: from,
          To: replyAddress(mailbox.address, conversationId, secret),
          'Message-ID': newId(),
        }),
      );

    const same = await ingestMessage(deps(), mailbox, reply(first!.conversationId));
    expect(same!.conversationId).toBe(first!.conversationId);
    const other = await ingestMessage(deps(), mailbox, reply(999_999));
    expect(other!.conversationId).not.toBe(first!.conversationId);
  });

  it('stores attachments under safe names, and clean HTML', async () => {
    const mailbox = await createMailbox();
    const raw = mime(
      { From: person(), 'Content-Type': 'multipart/mixed; boundary=b' },
      [
        '--b',
        'Content-Type: text/html',
        '',
        '<p onclick="x()">Hi</p><img src="https://tracker.example/a.gif">',
        '--b',
        'Content-Type: text/plain',
        'Content-Disposition: attachment; filename="../../../evil.txt"',
        '',
        'payload',
        '--b--',
      ].join('\r\n'),
    );
    const stored = await ingestMessage(deps(), mailbox, inbound(raw));

    const [message] = await test.db
      .select()
      .from(messages)
      .where(eq(messages.id, stored!.messageId));
    expect(message!.bodyHtmlSanitized).toBe('<p>Hi</p><img />');
    const [file] = await test.db
      .select()
      .from(attachments)
      .where(eq(attachments.messageId, stored!.messageId));
    expect(file).toMatchObject({ filename: 'evil.txt', contentType: 'text/plain', size: 7 });
    expect((await diskStorage(root).get(file!.storageKey)).toString()).toBe('payload');
  });

  it('opens a ticket saying a message was too large', async () => {
    const mailbox = await createMailbox();
    const headers = mime({ From: person(), Subject: 'Huge', 'Content-Type': 'text/plain' }, '');
    const stored = await ingestMessage(deps(), mailbox, inbound(headers, true));
    const conversation = await getConversation(test.db, stored!.conversationId);
    expect(conversation!.subject).toBe('Huge');
    expect(conversation!.messages[0]!.bodyText).toContain('too large');
  });

  it('keeps our own address from looping or passing as a team reply', async () => {
    const mailbox = await createMailbox();
    const stored = await ingestMessage(
      deps(),
      mailbox,
      inbound(mime({ From: mailbox.address, To: mailbox.address, 'Message-ID': newId() })),
    );
    const conversation = await getConversation(test.db, stored!.conversationId);
    expect(conversation!.messages).toMatchObject([{ direction: 'inbound' }]);
    const written = await test.db.select().from(events);
    expect(written.filter((e) => e.payload.conversationId === stored!.conversationId)).toEqual([]);
  });

  describe('Reply-To', () => {
    /** Files one message and says who the ticket is with. */
    async function filed(
      headers: (own: string) => Record<string, string>,
      source: 'live' | 'live-sent' | 'import-inbox' | 'import-sent' = 'live',
    ) {
      const mailbox = await createMailbox();
      const raw = mime({ Subject: 'Form', 'Message-ID': newId(), ...headers(mailbox.address) });
      const stored = await ingestMessage(deps(), mailbox, inbound(raw), source);
      const conversation = (await getConversation(test.db, stored!.conversationId))!;
      const [customer] = await test.db
        .select()
        .from(customers)
        .where(eq(customers.id, conversation.customerId));
      const written = await test.db.select().from(events);
      return {
        own: mailbox.address,
        customer: customer!,
        status: conversation.status,
        direction: conversation.messages[0]!.direction,
        from: conversation.participants.filter((p) => p.role === 'from').map((p) => p.address),
        everyone: conversation.participants.map((p) => p.address),
        events: written.filter((e) => e.payload.conversationId === conversation.id).length,
      };
    }

    it('names who wrote, instead of the address a form sends from', async () => {
      const visitor = person();
      const found = await filed((own) => ({
        From: 'Contact form <noreply@forms.example>',
        'Reply-To': `Grace Hopper <${visitor.toUpperCase()}>`,
        To: own,
      }));
      expect(found.customer).toMatchObject({ primaryEmail: visitor, name: 'Grace Hopper' });
      expect(found.everyone).toEqual([visitor]);
      expect(found.events).toBe(2);
    });

    it('works for a form that sends from our own address, which still sets nothing off', async () => {
      const visitor = person();
      const form = (own: string) => ({
        From: `Website <${own}>`,
        'Reply-To': visitor,
        To: own,
      });
      const live = await filed(form);
      expect(live).toMatchObject({
        direction: 'inbound',
        status: 'open',
        from: [visitor],
        events: 0,
      });
      expect(live.customer).toMatchObject({ primaryEmail: visitor, name: null });
      for (const source of ['import-inbox', 'import-sent'] as const) {
        expect(await filed(form, source)).toMatchObject({
          customer: { primaryEmail: visitor },
          direction: 'inbound',
          status: 'closed',
          events: 0,
        });
      }
    });

    it('is not followed to an address of ours, or to nowhere', async () => {
      const sender = person();
      const secret = deriveKey(secretKey, 'threading').toString('hex');
      const sales = await createMailbox();
      for (const replyTo of [
        (own: string) => own,
        (own: string) => replyAddress(own, 999_999, secret),
        () => sales.address,
        () => replyAddress(sales.address, 999_999, secret),
        () => 'nonsense',
      ]) {
        const found = await filed((own) => ({
          From: `Ada <${sender}>`,
          'Reply-To': replyTo(own),
          To: own,
        }));
        expect(found.customer).toMatchObject({ primaryEmail: sender, name: 'Ada' });
      }
    });

    it('changes nothing about mail the team sent', async () => {
      const ada = person();
      const found = await filed(
        (own) => ({ From: own, 'Reply-To': 'boss@elsewhere.example', To: ada }),
        'import-inbox',
      );
      expect(found).toMatchObject({ direction: 'outbound', customer: { primaryEmail: ada } });
    });
  });

  it('files a message the database refuses, instead of dropping or retrying it forever', async () => {
    const mailbox = await createMailbox();
    // Stands in for any input that gets through parsing but not into the database.
    await test.db.execute(
      `alter table conversations add constraint no_poison check (subject <> 'poison')`,
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const message = inbound(mime({ From: person(), Subject: 'poison' }));

    const stored = await ingestMessage(deps(), mailbox, message);
    await expect(ingestMessage(deps(), mailbox, message)).resolves.toBeNull();

    const conversation = await getConversation(test.db, stored!.conversationId);
    expect(conversation).toMatchObject({ needsReview: true });
    const ref = conversation!.messages[0]!.rawMimeRef!;
    await expect(diskStorage(root).get(ref)).resolves.toEqual(message.raw);
    log.mockRestore();
    await test.db.execute('alter table conversations drop constraint no_poison');
  });
});

/** Appends straight into a folder, so the test controls each message's date. */
async function append(address: string, folder: string, raw: Buffer, minutesAgo = 0) {
  const client = new ImapFlow({
    host: '127.0.0.1',
    port: 3143,
    secure: false,
    doSTARTTLS: false,
    auth: { user: address, pass: 'x' },
    logger: false,
  });
  await client.connect();
  // Fails when the folder is already there.
  if (folder !== 'INBOX') await client.mailboxCreate(folder).catch(() => {});
  await client.append(folder, raw, [], new Date(Date.now() - minutesAgo * 60_000));
  await client.logout();
}

async function sync(mailboxId: number) {
  const [mailbox] = await test.db.select().from(mailboxes).where(eq(mailboxes.id, mailboxId));
  const transport = await openTransport(mailbox!, diskStorage(root), secretKey);
  await syncMailbox(deps(), mailboxId, transport);
}

describe('connecting a mailbox', () => {
  it('imports history as closed and read, then reopens on a customer reply', async () => {
    const mailbox = await createMailbox();
    const agent = await createAgent(test.db, { email: person(), name: 'Agent' });
    const ada = person();
    const [question, answer, outreach, followUp] = [newId(), newId(), newId(), newId()];
    await append(
      mailbox.address,
      'INBOX',
      mime({ From: ada, To: mailbox.address, Subject: 'Old', 'Message-ID': question }),
      60,
    );
    await append(
      mailbox.address,
      'Sent',
      mime({ From: mailbox.address, To: ada, 'In-Reply-To': question, 'Message-ID': answer }),
      50,
    );
    // Started by the team, so the answer only threads if Sent is read in date order.
    await append(
      mailbox.address,
      'Sent',
      mime({ From: mailbox.address, To: person(), Subject: 'Hello', 'Message-ID': outreach }),
      40,
    );
    await append(
      mailbox.address,
      'INBOX',
      mime({ From: ada, 'In-Reply-To': outreach, 'Message-ID': followUp }),
      30,
    );

    await connectMailbox(deps(), mailbox.id, 'import');
    await sync(mailbox.id);
    await sync(mailbox.id);

    const imported = await conversationsOf(mailbox.id);
    expect(imported).toMatchObject([
      { subject: 'Old', status: 'closed' },
      { subject: 'Hello', status: 'closed' },
    ]);
    const thread = await getConversation(test.db, imported[0]!.id);
    expect(thread!.messages).toMatchObject([
      { direction: 'inbound' },
      { direction: 'outbound', sentStatus: 'sent', authorAgentId: null },
    ]);
    expect((await getConversation(test.db, imported[1]!.id))!.messages).toHaveLength(2);
    const ids = imported.map((c) => c.id);
    await expect(unreadConversationIds(test.db, agent.id, ids)).resolves.toEqual([]);
    const written = await test.db.select().from(events);
    expect(written.filter((e) => ids.includes(e.payload.conversationId as number))).toEqual([]);

    await append(
      mailbox.address,
      'INBOX',
      mime({ From: ada, 'In-Reply-To': answer, 'Message-ID': newId() }),
    );
    await sync(mailbox.id);
    expect((await conversationsOf(mailbox.id))[0]).toMatchObject({ status: 'open' });
    await expect(unreadConversationIds(test.db, agent.id, ids)).resolves.toEqual([ids[0]]);
  });

  it('starts fresh, and the sync job picks up only new mail', async () => {
    const mailbox = await createMailbox();
    const send = (subject: string) =>
      append(
        mailbox.address,
        'INBOX',
        mime({ From: person(), Subject: subject, 'Message-ID': newId() }),
      );
    await send('Before');
    // Nothing is read until someone has chosen how to start.
    await sync(mailbox.id);
    expect(await conversationsOf(mailbox.id)).toEqual([]);

    await connectMailbox(deps(), mailbox.id, 'fresh');
    // Other tests' mailboxes are in the same database, so open only this one.
    const stop = startIngest(deps(), {
      open: (other, ...rest) =>
        other.id === mailbox.id ? openTransport(other, ...rest) : Promise.reject(new Error('skip')),
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await send('After');
      await vi.waitFor(
        async () => expect(await conversationsOf(mailbox.id)).toMatchObject([{ subject: 'After' }]),
        10_000,
      );
    } finally {
      await stop();
      log.mockRestore();
    }
  });
});

describe('the Sent folder after connecting', () => {
  it('adds replies sent from another mail app, but not copies of our own', async () => {
    const mailbox = await createMailbox();
    const ada = person();
    const question = newId();
    // An older sent message, so the folder exists and history stays out.
    await append(mailbox.address, 'Sent', mime({ From: mailbox.address, To: ada }), 60);
    await connectMailbox(deps(), mailbox.id, 'fresh');

    await append(
      mailbox.address,
      'INBOX',
      mime({ From: ada, To: mailbox.address, Subject: 'Hi', 'Message-ID': question }),
      0,
    );
    await sync(mailbox.id);
    const [ticket] = await conversationsOf(mailbox.id);

    const reply = { From: mailbox.address, To: ada, 'In-Reply-To': question };
    await append(mailbox.address, 'Sent', mime({ ...reply, 'Message-ID': newId() }, 'Done'), 0);
    // A provider may give the Sent copy of our reply a new Message-ID.
    const token = replyAddress(
      mailbox.address,
      ticket!.id,
      deriveKey(secretKey, 'threading').toString('hex'),
    );
    await append(
      mailbox.address,
      'Sent',
      mime({ ...reply, 'Reply-To': token, 'Message-ID': newId() }),
      0,
    );
    // Something the team started: kept, but not put in front of anyone as open work.
    await append(
      mailbox.address,
      'Sent',
      mime({ From: mailbox.address, To: person(), Subject: 'Outreach', 'Message-ID': newId() }),
      0,
    );
    await sync(mailbox.id);
    await sync(mailbox.id);

    const found = await getConversation(test.db, ticket!.id);
    expect(found!.messages.map((m) => [m.direction, m.sentStatus])).toEqual([
      ['inbound', null],
      ['outbound', 'sent'],
    ]);
    expect(await conversationsOf(mailbox.id)).toMatchObject([
      { status: 'open' },
      { subject: 'Outreach', status: 'closed' },
    ]);
  });
});

describe('filtering', () => {
  const from = (address: string, headers: Record<string, string> = {}, to = 'x@example.com') =>
    inbound(mime({ From: address, To: to, Subject: 'Hi', 'Message-ID': newId(), ...headers }));
  const heldIn = async (mailboxId: number) =>
    (await listHeld(test.db, { limit: 200 })).filter((h) => h.mailboxId === mailboxId);
  const eventCount = () => test.db.$count(events);

  it('holds a blocked sender: no ticket, no customer and no event', async () => {
    const mailbox = await createMailbox();
    const sender = person();
    await addFilter(test.db, { list: 'block', value: sender, mailboxId: mailbox.id });
    const before = await eventCount();
    const mail = from(sender);

    expect(await ingestMessage(deps(), mailbox, mail)).toBeNull();
    // Fetched again, it is not held twice.
    expect(await ingestMessage(deps(), mailbox, mail)).toBeNull();

    expect(await conversationsOf(mailbox.id)).toHaveLength(0);
    expect(await heldIn(mailbox.id)).toMatchObject([{ sender, subject: 'Hi', matched: sender }]);
    expect(await eventCount()).toBe(before);
    expect(await test.db.$count(customers, eq(customers.primaryEmail, sender))).toBe(0);
  });

  it('lets only the allowlist in, and answers to what the team sent', async () => {
    const mailbox = await createMailbox();
    const friend = person();
    await addFilter(test.db, { list: 'allow', value: friend, mailboxId: mailbox.id });
    // While the mailbox uses the blocklist, the allowlist changes nothing.
    expect(await ingestMessage(deps(), mailbox, from(person()))).not.toBeNull();
    await setFilterMode(test.db, mailbox.id, 'allow');

    expect(await ingestMessage(deps(), mailbox, from(friend))).not.toBeNull();
    expect(await ingestMessage(deps(), mailbox, from(person()))).toBeNull();

    const sent = newId();
    const outgoing = from(mailbox.address, { 'Message-ID': sent }, person());
    await ingestMessage(deps(), mailbox, outgoing, 'live-sent');
    const answer = from(person(), { 'In-Reply-To': sent });
    expect(await ingestMessage(deps(), mailbox, answer)).not.toBeNull();

    const secret = deriveKey(secretKey, 'threading').toString('hex');
    const signed = replyAddress(mailbox.address, 999_999, secret);
    expect(await ingestMessage(deps(), mailbox, from(person(), {}, signed))).not.toBeNull();

    expect(await heldIn(mailbox.id)).toMatchObject([{ matched: null }]);
  });

  it('does not take a reference to a customer’s own mail as an answer', async () => {
    const mailbox = await createMailbox();
    const first = newId();
    await ingestMessage(deps(), mailbox, from(person(), { 'Message-ID': first }));
    await setFilterMode(test.db, mailbox.id, 'allow');
    const stranger = from(person(), { 'In-Reply-To': first });
    expect(await ingestMessage(deps(), mailbox, stranger)).toBeNull();
  });

  it('judges a contact form by the visitor', async () => {
    const mailbox = await createMailbox();
    const visitor = person();
    await addFilter(test.db, { list: 'block', value: visitor });
    const form = from(mailbox.address, { 'Reply-To': visitor }, mailbox.address);
    expect(await ingestMessage(deps(), mailbox, form)).toBeNull();
    expect(await heldIn(mailbox.id)).toMatchObject([{ sender: visitor }]);
  });

  it('does not filter imported history', async () => {
    const mailbox = await createMailbox();
    await setFilterMode(test.db, mailbox.id, 'allow');
    const old = from(person());
    expect(await ingestMessage(deps(), mailbox, old, 'import-inbox')).not.toBeNull();
  });

  it('files released mail on the next run, even with the mail server away', async () => {
    const mailbox = await createMailbox();
    const sender = person();
    await addFilter(test.db, { list: 'block', value: sender, mailboxId: mailbox.id });
    await ingestMessage(deps(), mailbox, from(sender));
    const [held] = await heldIn(mailbox.id);

    expect(await releaseHeld(test.db, held!.id)).toBe(mailbox.id);
    expect(await heldIn(mailbox.id)).toHaveLength(0);
    // The mailbox has no cursor, so nothing is asked of a server.
    await syncMailbox(deps(), mailbox.id, undefined as never);

    expect(await conversationsOf(mailbox.id)).toMatchObject([{ status: 'open' }]);
    expect(await test.db.$count(heldMessages, eq(heldMessages.id, held!.id))).toBe(0);
  });
});
