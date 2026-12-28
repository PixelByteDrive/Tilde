import { deriveKey, type Storage } from '@tilde/storage';
import { replyAddress } from '@tilde/threading';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeConversation } from './compose';
import { createConversation, getConversation } from './conversations';
import { storeIncoming } from './incoming';
import { conversationDetail, listMessages } from './queries';
import { queueReply } from './replies';
import * as s from './schema';
import { createTestDb, type TestDb } from './testing';

let test: TestDb;
const files = new Map<string, Buffer>();
const storage: Storage = {
  async put(area, data) {
    const key = `${area}/${randomUUID()}`;
    files.set(key, data);
    return key;
  },
  get: async (key) => files.get(key)!,
};
const outbox = { storage, secretKey: 'k'.repeat(32) };

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(() => test?.drop());

const person = (name: string) => `${name}-${randomUUID()}@example.org`;
type People = { address: string; role: 'from' | 'to' | 'cc' }[];

/** Files a message as the worker would. */
async function mail(
  from: string,
  cc: string[],
  {
    conversationId = null,
    name = null,
  }: { conversationId?: number | null; name?: string | null } = {},
) {
  const { mailboxId } = await test.seed();
  const people: People = [
    { address: from, role: 'from' },
    ...cc.map((address) => ({ address, role: 'cc' as const })),
  ];
  const stored = await storeIncoming(test.db, {
    mailboxId,
    rfcMessageId: `<${randomUUID()}@example.org>`,
    direction: 'inbound',
    customer: { email: from, name },
    conversationId,
    needsReview: false,
    subject: 'Order',
    participants: people,
    message: { bodyText: 'Hi', bodyHtmlSanitized: null, rawMimeRef: 'x', providerMessageId: '1' },
    attachments: [],
    importedAt: null,
    reopens: true,
    event: null,
  });
  return stored!.conversationId;
}

const defaults = async (id: number) => (await conversationDetail(test.db, id)).replyTo;
const sentWith = (message: { rawMimeRef: string | null }) =>
  JSON.parse(files.get(message.rawMimeRef!)!.toString());

describe('default reply recipients', () => {
  it('are the latest writer, with everyone else on Cc', async () => {
    const [ada, bob, grace] = [person('ada'), person('bob'), person('grace')];
    const id = await mail(ada, [bob]);
    expect(await defaults(id)).toEqual({ to: [ada], cc: [bob] });
    await mail(grace, [ada], { conversationId: id });
    expect(await defaults(id)).toEqual({ to: [grace], cc: [ada, bob] });
  });

  it('leave out every address of ours, and machines', async () => {
    const [ada, bob] = [person('ada'), person('bob')];
    const { mailboxId } = await test.seed();
    const [other] = await test.db.select().from(s.mailboxes).where(eq(s.mailboxes.id, mailboxId));
    const token = replyAddress(
      other!.address,
      7,
      deriveKey(outbox.secretKey, 'threading').toString('hex'),
    );
    const id = await mail(ada, [
      other!.address,
      // Signed with a key that has since been replaced, which still reaches us.
      token,
      bob,
      'mailer-daemon@example.org',
      'postmaster@example.net',
      'not-sendable@localhost',
    ]);
    // A bounce is not someone to write back to.
    await mail('mailer-daemon@example.org', [], { conversationId: id });
    expect(await defaults(id)).toEqual({ to: [ada], cc: [bob] });
  });

  it('fall back to the customer, and name nobody twice', async () => {
    const ada = person('ada');
    const { mailboxId } = await test.seed();
    const [customer] = await test.db.insert(s.customers).values({ primaryEmail: ada }).returning();
    const alias = person('ada-at-home');
    await test.db.insert(s.customerIdentities).values({ customerId: customer!.id, email: alias });
    const { id } = await createConversation(test.db, {
      subject: 'Outreach',
      mailboxId,
      customerId: customer!.id,
      participants: [
        { address: ada, role: 'to' },
        { address: ada, role: 'cc' },
        { address: alias, role: 'from' },
      ],
    });
    expect(await defaults(id)).toEqual({ to: [ada], cc: [] });
  });

  it('never name someone who was only on Bcc', async () => {
    const [ada, bob, eve] = [person('ada'), person('bob'), person('eve')];
    const id = await mail(ada, []);
    const reply = { conversationId: id, agentId: null, text: 'Hello' };
    const message = await queueReply(test.db, outbox, {
      ...reply,
      to: [ada],
      cc: [bob, ada.toUpperCase()],
      bcc: [eve, bob],
    });
    // Each address gets one copy, under the most visible heading it was given.
    expect(sentWith(message)).toMatchObject({ to: [ada], cc: [bob], bcc: [eve] });
    const people = (await getConversation(test.db, id))!.participants.map((p) => p.address);
    expect(people).not.toContain(eve);
    expect(await defaults(id)).toEqual({ to: [ada], cc: [bob] });
  });

  it('are not used for replies that name nobody, which go to the customer', async () => {
    const [ada, grace] = [person('ada'), person('grace')];
    const id = await mail(ada, []);
    await mail(grace, [], { conversationId: id });
    const message = await queueReply(test.db, outbox, {
      conversationId: id,
      agentId: null,
      text: 'Hello',
    });
    expect(sentWith(message)).toMatchObject({ to: [ada], cc: [] });
  });
});

it('says who wrote each message', async () => {
  const [ada, grace] = [person('ada'), person('grace')];
  const id = await mail(ada, [], { name: 'Ada' });
  await mail(grace, [], { conversationId: id, name: 'Grace' });
  const [ann] = await test.db
    .insert(s.agents)
    .values({ email: `${randomUUID()}@example.com`, name: 'Ann' })
    .returning();
  await queueReply(test.db, outbox, { conversationId: id, agentId: ann!.id, text: 'Hello' });
  await queueReply(test.db, outbox, { conversationId: id, agentId: null, text: 'Hello' });
  const { items } = await listMessages(test.db, id, { limit: 10 });
  expect(items.map((m) => m.author)).toEqual([
    { name: 'Ada', email: ada },
    { name: 'Grace', email: grace },
    { name: 'Ann', email: ann!.email },
    null,
  ]);
});

it('starts a ticket with several people, for the first of them', async () => {
  const { mailboxId } = await test.seed();
  const [ada, bob, cat, eve] = ['ada', 'bob', 'cat', 'eve'].map(person) as [
    string,
    string,
    string,
    string,
  ];
  const id = await composeConversation(test.db, outbox, {
    mailboxId,
    agentId: null,
    to: [ada, bob, ada],
    cc: [cat],
    bcc: [eve],
    subject: 'News',
    text: 'Hello',
  });
  const found = (await getConversation(test.db, id))!;
  expect(sentWith(found.messages[0]!)).toMatchObject({ to: [ada, bob], cc: [cat], bcc: [eve] });
  const detail = await conversationDetail(test.db, id);
  expect(detail.customer.primaryEmail).toBe(ada);
  expect(detail.replyTo).toEqual({ to: [ada], cc: [bob, cat] });
});
