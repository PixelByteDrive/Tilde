import {
  addMessage,
  addNote,
  addUpload,
  agents,
  createConversation,
  events,
  listDrafts,
  mailboxes,
  messages,
  queueReply,
  retryMessage,
  saveDraft,
  uploads,
} from '@tilde/db';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { loadConfig } from '@tilde/shared/config';
import { strings } from '@tilde/shared/strings';
import { diskStorage, type FileStorage } from '@tilde/storage';
import { Queue } from 'bullmq';
import { asc, eq, sql } from 'drizzle-orm';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { saveCredentials } from '@tilde/mailboxes';
import { startCleanup } from './cleanup';
import { deliver, type SenderDeps, startSender } from './send';

const secretKey = 'k'.repeat(32);
const connection = { url: loadConfig().redisUrl };
const queueName = `test-send-${randomUUID()}`;
let test: TestDb;
let storage: FileStorage;
let dir: string;
let deps: SenderDeps;
const servers: Server[] = [];

beforeAll(async () => {
  test = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), 'tilde-send-'));
  storage = diskStorage(dir);
  deps = { db: test.db, storage, secretKey, connection, queueName };
});

afterAll(async () => {
  const queue = new Queue(queueName, { connection });
  await queue.obliterate({ force: true });
  await queue.close();
  servers.forEach((server) => server.close());
  await test?.drop();
  await rm(dir, { recursive: true, force: true });
});

const smtpAt = (port: number) =>
  saveCredentials(storage, secretKey, {
    imap: { host: '127.0.0.1', port: 3143, security: 'none', auth: { user: 'u', password: 'x' } },
    smtp: { host: '127.0.0.1', port, security: 'none' },
  });

async function useSmtp(mailboxId: number, port: number) {
  const credentialsRef = await smtpAt(port);
  await test.db.update(mailboxes).set({ credentialsRef }).where(eq(mailboxes.id, mailboxId));
}

/** A conversation with one inbound message, in a mailbox that sends to the given port. */
async function setup(port = 1026) {
  const { mailboxId, customerId } = await test.seed();
  await useSmtp(mailboxId, port);
  const subject = `Question ${randomUUID()}`;
  const { id } = await createConversation(test.db, { subject, mailboxId, customerId });
  const first = `<${randomUUID()}@example.org>`;
  await addMessage(test.db, id, {
    direction: 'inbound',
    authorCustomerId: customerId,
    rfcMessageId: first,
  });
  const [agent] = await test.db
    .insert(agents)
    .values({ email: `${randomUUID()}@example.com`, name: 'Agent' })
    .returning();
  return {
    mailboxId,
    subject,
    first,
    reply: { conversationId: id, agentId: agent!.id, text: 'Hi' },
  };
}

const queue = (reply: Parameters<typeof queueReply>[2]) => queueReply(test.db, deps, reply);

const statusOf = async (id: number) =>
  (await test.db.select().from(messages).where(eq(messages.id, id)))[0]!.sentStatus;

async function eventsFor(id: number) {
  const rows = await test.db
    .select()
    .from(events)
    .where(sql`${events.payload}->>'messageId' = ${String(id)}`)
    .orderBy(asc(events.id));
  return rows.map((row) => ({ type: row.type, ...row.payload }));
}

async function delivered(subject: string) {
  const query = encodeURIComponent(`subject:"${subject}"`);
  const response = await fetch(`http://127.0.0.1:8026/api/v1/search?query=${query}`);
  return ((await response.json()) as { messages: { ID: string }[] }).messages;
}

/** A minimal SMTP server that answers RCPT and the message body as told. */
async function fakeSmtp(answer: { rcpt?: (line: string) => string; data?: string | null }) {
  const received: string[] = [];
  const contents: string[] = [];
  const server = createServer((socket) => {
    let inData = false;
    let buffer = '';
    socket.on('error', () => {});
    socket.write('220 fake\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      let end: number;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (inData) {
          contents.push(line);
          if (line !== '.') continue;
          inData = false;
          // Null: take the message, then drop the connection without saying so.
          if (answer.data === null) socket.destroy();
          else socket.write(`${answer.data ?? '250 ok'}\r\n`);
        } else if (line === 'DATA') {
          inData = true;
          socket.write('354 go\r\n');
        } else if (line.startsWith('RCPT')) {
          received.push(line);
          socket.write(`${answer.rcpt?.(line) ?? '250 ok'}\r\n`);
        } else socket.write('250 ok\r\n');
      }
    });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { port: (server.address() as AddressInfo).port, received, contents };
}

it('answers mail that had no subject with a bare "Re:", so the reply threads', async () => {
  const { mailboxId, customerId } = await test.seed();
  const subject = strings.mail.noSubject;
  const { id } = await createConversation(test.db, { subject, mailboxId, customerId });

  const message = await queue({ conversationId: id, agentId: null, text: 'Hi' });

  const outbound = JSON.parse((await storage.get(message.rawMimeRef!)).toString());
  expect(outbound.subject).toBe('Re:');
});

it('sends a queued reply once, however many jobs and workers there are', async () => {
  const { reply, subject, first } = await setup();
  const request = { ...reply, requestId: 'click-1' };
  const [message, again] = await Promise.all([queue(request), queue(request)]);
  expect(again.id).toBe(message.id);

  await Promise.all([1, 2, 3, 4].map(() => deliver(deps, message.id)));
  await deliver(deps, message.id);

  expect(await statusOf(message.id)).toBe('sent');
  const found = await delivered(subject);
  expect(found).toHaveLength(1);
  const raw = await fetch(`http://127.0.0.1:8026/api/v1/message/${found[0]!.ID}/raw`);
  const mail = await raw.text();
  expect(mail).toContain(`In-Reply-To: ${first}`);
  expect(mail).toMatch(/Reply-To: support-[^@]+/);
  expect((await eventsFor(message.id)).map((e) => e.type)).toEqual([
    'message.queued',
    'message.sending',
    'message.sent',
  ]);
});

it('never sends a note', async () => {
  const { reply } = await setup();
  const storageKey = await storage.put('attachments', Buffer.from('x'));
  const files = [{ filename: 'a.txt', contentType: 'text/plain', size: 1, storageKey }];
  const note = await addNote(test.db, { ...reply, files });
  await deliver(deps, note.id);
  expect(note.sentStatus).toBeNull();
  await expect(retryMessage(test.db, note.id)).resolves.toBeUndefined();
  expect((await eventsFor(note.id)).map((e) => e.type)).toEqual(['message.note_added']);
});

it('sends files as they are, over SMTP, and again after a failure or a partial refusal', async () => {
  const { reply, subject, mailboxId } = await setup(1); // Nothing listens on port 1.
  const owner = { agentId: reply.agentId };
  const bytes = {
    'photo.png': [randomBytes(100_000), 'image/png'],
    // Mail would normally rewrite the line ends in these two.
    'note.txt': [Buffer.from('a\nb\r\nc\r\u00e9'), 'text/plain'],
    'mail.eml': [Buffer.from('Subject: x\n\nhello\n.\nbye'), 'message/rfc822'],
  } satisfies Record<string, [Buffer, string]>;
  const ids: number[] = [];
  for (const [filename, [content, contentType]] of Object.entries(bytes)) {
    const storageKey = await storage.put('attachments', content);
    const file = { filename, contentType, size: content.length, storageKey };
    ids.push((await addUpload(test.db, owner, file)).id);
  }
  const message = await queue({ ...reply, html: '<p>Hi</p>', uploads: { owner, ids } });
  await deliver(deps, message.id, true);
  expect(await statusOf(message.id)).toBe('failed');

  async function check() {
    const [mail] = await delivered(subject);
    const response = await fetch(`http://127.0.0.1:8026/api/v1/message/${mail!.ID}`);
    const { Attachments } = (await response.json()) as {
      Attachments: { PartID: string; FileName: string }[];
    };
    expect(Attachments.map((a) => a.FileName)).toEqual(Object.keys(bytes));
    for (const { PartID, FileName } of Attachments) {
      const part = await fetch(`http://127.0.0.1:8026/api/v1/message/${mail!.ID}/part/${PartID}`);
      const content = Buffer.from(await part.arrayBuffer());
      expect(content.equals(bytes[FileName as keyof typeof bytes][0])).toBe(true);
    }
  }
  await useSmtp(mailboxId, 1026);
  await retryMessage(test.db, message.id);
  await deliver(deps, message.id);
  expect(await statusOf(message.id)).toBe('sent');
  await check();

  // What waits to be retried after a partial refusal still names the files, not their bytes.
  const server = await fakeSmtp({
    rcpt: (line) => (line.includes('bad@') ? '550 no such user' : '250 ok'),
  });
  const partial = await setup(server.port);
  const storageKey = await storage.put('attachments', bytes['photo.png'][0]);
  const files = [{ filename: 'photo.png', contentType: 'image/png', size: 100_000, storageKey }];
  const to = ['good@example.org', 'bad@example.org'];
  const refused = await queue({ ...partial.reply, to, files });
  await deliver(deps, refused.id);
  const [row] = await test.db.select().from(messages).where(eq(messages.id, refused.id));
  const waiting = JSON.parse((await storage.get(row!.rawMimeRef!)).toString());
  expect(waiting).toMatchObject({ attachments: files, envelopeTo: ['bad@example.org'] });
  await useSmtp(partial.mailboxId, 1026);
  await retryMessage(test.db, refused.id);
  await deliver(deps, refused.id);
  const [again] = await delivered(partial.subject);
  expect(again).toMatchObject({ Attachments: 1 });
});

it('removes unused uploads, and never sends a draft', async () => {
  const { reply, subject } = await setup();
  const owner = { agentId: reply.agentId };
  const add = async (filename: string) => {
    const storageKey = await storage.put('attachments', Buffer.from(filename));
    const file = { filename, contentType: 'text/plain', size: filename.length, storageKey };
    return { ...(await addUpload(test.db, owner, file)), storageKey };
  };
  const [unused, inDraft] = [await add('unused'), await add('draft')];
  await saveDraft(
    test.db,
    reply.agentId,
    { conversationId: reply.conversationId, kind: 'reply' },
    {
      html: '<p>Not yet</p>',
      recipients: null,
      subject: '',
      mailboxId: null,
      leaveOutSignature: false,
      uploadIds: [inDraft.id],
    },
    { base: null },
  );
  await test.db.update(uploads).set({ lastUsedAt: new Date(0) });
  const stops = [startCleanup({ db: test.db, storage }), startSender({ ...deps, sweepMs: 50 })];
  try {
    await vi.waitFor(() => expect(storage.get(unused.storageKey)).rejects.toThrow(), 5000);
    expect((await storage.get(inDraft.storageKey)).toString()).toBe('draft');
    expect(await listDrafts(test.db, reply.agentId, reply.conversationId)).toHaveLength(1);
    expect(await delivered(subject)).toHaveLength(0);
  } finally {
    await Promise.all(stops.map((stop) => stop()));
  }
});

it('picks up work without a job, retries with backoff, and can be resent by hand', async () => {
  const { reply, subject, mailboxId } = await setup(1); // Nothing listens on port 1.
  const message = await queue(reply);
  const stop = startSender({ ...deps, sweepMs: 50, attempts: 2, backoffMs: 50 });
  try {
    await vi.waitFor(async () => expect(await statusOf(message.id)).toBe('failed'), 5000);
    expect((await eventsFor(message.id)).map((e) => e.type)).toEqual([
      'message.queued',
      'message.sending',
      'message.retrying',
      'message.sending',
      'message.failed',
    ]);

    await useSmtp(mailboxId, 1026);
    const clicks = await Promise.all([
      retryMessage(test.db, message.id),
      retryMessage(test.db, message.id),
    ]);
    expect(clicks.filter(Boolean)).toHaveLength(1);
    await vi.waitFor(async () => expect(await statusOf(message.id)).toBe('sent'), 5000);
    expect(await delivered(subject)).toHaveLength(1);
  } finally {
    await stop();
  }
});

it('does not resend when it cannot tell whether the message went out', async () => {
  const dropped = await fakeSmtp({ data: null });
  const { reply } = await setup(dropped.port);
  const message = await queue(reply);
  await deliver(deps, message.id);
  expect(await statusOf(message.id)).toBe('failed');
  expect((await eventsFor(message.id)).at(-1)).toMatchObject({ reason: 'delivery_unknown' });
  expect(dropped.received).toHaveLength(1);
});

it('fails a message whose worker died mid-send, but not one still being sent', async () => {
  const { reply, subject } = await setup();
  const message = await queue(reply);
  // What a killed process leaves: claimed, with no lock held.
  await test.db.update(messages).set({ sentStatus: 'sending' }).where(eq(messages.id, message.id));
  const stop = startSender({ ...deps, sweepMs: 50 });
  try {
    await vi.waitFor(async () => expect(await statusOf(message.id)).toBe('failed'), 5000);
    expect(await delivered(subject)).toHaveLength(0);
  } finally {
    await stop();
  }
});

it('reports a partial refusal and retries only the refused recipient', async () => {
  let refuse = true;
  const server = await fakeSmtp({
    rcpt: (line) => (refuse && line.includes('bad@') ? '550 no such user' : '250 ok'),
  });
  const { reply } = await setup(server.port);
  const message = await queue({ ...reply, to: ['good@example.org', 'bad@example.org'] });
  await deliver(deps, message.id);
  expect(await statusOf(message.id)).toBe('failed');
  expect((await eventsFor(message.id)).at(-1)).toMatchObject({
    reason: 'partially_refused',
    rejected: ['bad@example.org'],
  });

  refuse = false;
  server.received.length = 0;
  await retryMessage(test.db, message.id);
  await deliver(deps, message.id);
  expect(await statusOf(message.id)).toBe('sent');
  expect(server.received).toEqual(['RCPT TO:<bad@example.org>']);
});

/** Who Mailpit was told to deliver to, whether or not the message names them. */
async function recipientsOf(subject: string) {
  const found = await delivered(subject);
  return Promise.all(
    found.map(async ({ ID }) => {
      const response = await fetch(`http://127.0.0.1:8026/api/v1/message/${ID}`);
      const mail = (await response.json()) as Record<'To' | 'Cc' | 'Bcc', { Address: string }[]>;
      const list = (field: 'To' | 'Cc' | 'Bcc') => (mail[field] ?? []).map((a) => a.Address);
      return { to: list('To'), cc: list('Cc'), bcc: list('Bcc') };
    }),
  );
}

it('delivers to Bcc without telling anyone, also when only some recipients were refused', async () => {
  const people = { to: ['ada@example.org'], cc: ['bob@example.org'], bcc: ['eve@example.org'] };
  const direct = await setup();
  await deliver(deps, (await queue({ ...direct.reply, ...people })).id);
  expect(await recipientsOf(direct.subject)).toEqual([people]);

  // Mailpit adds a Bcc line of its own, so what is really sent is read from another server.
  const server = await fakeSmtp({
    rcpt: (line) => (line.includes('eve@') ? '450 try later' : '250 ok'),
  });
  const { reply, subject, mailboxId } = await setup(server.port);
  const message = await queue({ ...reply, ...people });
  await deliver(deps, message.id);
  expect(server.received).toEqual([
    'RCPT TO:<ada@example.org>',
    'RCPT TO:<bob@example.org>',
    'RCPT TO:<eve@example.org>',
  ]);
  expect(server.contents).toContain('To: ada@example.org');
  expect(server.contents.join('\n')).not.toMatch(/bcc|eve@/i);
  expect(await statusOf(message.id)).toBe('failed');

  const retry = await fakeSmtp({});
  await useSmtp(mailboxId, retry.port);
  await retryMessage(test.db, message.id);
  await deliver(deps, message.id);
  expect(retry.received).toEqual(['RCPT TO:<eve@example.org>']);
  expect(retry.contents.join('\n')).not.toMatch(/bcc|eve@/i);
  expect(await statusOf(message.id)).toBe('sent');

  // The same retry against Mailpit reaches only the one who was refused.
  await test.db.update(messages).set({ sentStatus: 'queued' }).where(eq(messages.id, message.id));
  await useSmtp(mailboxId, 1026);
  await deliver(deps, message.id);
  expect(await recipientsOf(subject)).toEqual([people]);
});
