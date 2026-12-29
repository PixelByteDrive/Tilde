import { EVERYTHING } from '@tilde/shared/permissions';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runActions } from './actions';
import { createAgent } from './auth';
import { composeConversation } from './compose';
import { markRead } from './conversations';
import { type IncomingMail, storeIncoming } from './incoming';
import { notificationsFor } from './notifications';
import { createTestDb, type TestDb } from './testing';
import { assignConversation } from './tickets';

let test: TestDb;
let ann: number;
let bob: number;
let mailboxId: number;
const storage = { put: async () => `outbox/${randomUUID()}`, get: async () => Buffer.from('') };
const outbox = { storage, secretKey: 'k'.repeat(32) };

beforeAll(async () => {
  test = await createTestDb();
  ({ mailboxId } = await test.seed());
  ann = (await createAgent(test.db, { email: 'ann@example.com', name: 'Ann' })).id;
  bob = (await createAgent(test.db, { email: 'bob@example.com', name: 'Bob' })).id;
});
afterAll(() => test?.drop());

const mail = (over: Partial<IncomingMail> = {}) =>
  storeIncoming(test.db, {
    mailboxId,
    rfcMessageId: `<${randomUUID()}@example.org>`,
    direction: 'inbound',
    customer: { email: 'priya@example.org', name: 'Priya' },
    conversationId: null,
    needsReview: false,
    subject: 'Kiln',
    participants: [],
    message: { bodyText: 'Hi', bodyHtmlSanitized: null, rawMimeRef: 'x', providerMessageId: 'x' },
    attachments: [],
    importedAt: null,
    reopens: true,
    event: { automated: null },
    ...over,
  });
/** As the worker does once no rule has anything more to say about them. */
const rulesRan = () => test.db.execute(sql`update events set rules_processed_at = now()`);
/** What each of them is told from here on. */
async function listen() {
  const start = {
    ann: (await notificationsFor(test.db, ann)).items.map((i) => i.id),
    bob: (await notificationsFor(test.db, bob)).items.map((i) => i.id),
  };
  return async (who: 'ann' | 'bob') => {
    await rulesRan();
    const { items } = await notificationsFor(test.db, who === 'ann' ? ann : bob);
    return items
      .filter((item) => !start[who].includes(item.id))
      .map(({ kind, conversationId, by }) => ({ kind, conversationId, by }));
  };
}
const as = (agentId: number | null) => ({ ...outbox, agentId, permissions: EVERYTHING });

it('tells everyone about a new unclaimed ticket, once no rule has moved it', async () => {
  const told = await listen();
  const { conversationId } = (await mail())!;
  // A rule may still be about to call it spam.
  expect((await notificationsFor(test.db, ann)).items).toEqual([]);
  const found = [{ kind: 'new', conversationId, by: null }];
  expect(await told('ann')).toEqual(found);
  expect(await told('bob')).toEqual(found);
  // Nobody is told of one that has been claimed, read or put away.
  await runActions(test.db, as(ann), conversationId, [{ type: 'add_assignee', agentId: ann }]);
  expect(await told('bob')).toEqual([]);

  const spam = (await mail())!;
  await runActions(test.db, as(null), spam.conversationId, [
    { type: 'set_status', status: 'spam' },
  ]);
  const read = (await mail())!;
  await markRead(test.db, ann, read.conversationId, read.messageId);
  expect(await told('ann')).toEqual([]);
  expect(await told('bob')).toEqual([{ ...found[0], conversationId: read.conversationId }]);
});

it('tells whoever has a ticket about answers, and nobody about machines or history', async () => {
  const { conversationId } = (await mail())!;
  await assignConversation(test.db, conversationId, { add: ann, by: ann });
  const told = await listen();
  const first = (await mail({ conversationId }))!;
  expect(await told('ann')).toEqual([{ kind: 'answer', conversationId, by: null }]);
  expect(await told('bob')).toEqual([]);
  await markRead(test.db, ann, conversationId, first.messageId);

  await mail({ conversationId, reopens: false, event: { automated: 'auto-reply' } });
  await mail({ conversationId, importedAt: new Date(), event: null });
  await mail({ importedAt: new Date(), event: null });
  expect(await told('ann')).toEqual([]);

  await runActions(test.db, as(bob), conversationId, [{ type: 'set_status', status: 'trash' }]);
  await mail({ conversationId });
  expect(await told('ann')).toEqual([]);
});

it('tells someone about a ticket they were given, not about one they took', async () => {
  const [one, two, three] = [(await mail())!, (await mail())!, (await mail())!];
  for (const { conversationId, messageId } of [one, two, three]) {
    await markRead(test.db, ann, conversationId, messageId);
    await markRead(test.db, bob, conversationId, messageId);
  }
  const told = await listen();
  const give = { type: 'add_assignee', agentId: bob } as const;
  await runActions(test.db, as(ann), one.conversationId, [give]);
  await runActions(test.db, as(bob), two.conversationId, [give]);
  await runActions(test.db, as(null), three.conversationId, [give]);
  // Already having it, he is not told again when someone joins him.
  await runActions(test.db, as(ann), two.conversationId, [{ ...give, agentId: ann }]);
  expect(await told('bob')).toEqual([
    { kind: 'assigned', conversationId: three.conversationId, by: null },
    { kind: 'assigned', conversationId: one.conversationId, by: 'Ann' },
  ]);
  expect(await told('ann')).toEqual([]);

  await composeConversation(test.db, outbox, {
    agentId: ann,
    to: ['new@example.org'],
    subject: 'Mine',
    text: 'Hello',
    mailboxId,
  });
  expect(await told('ann')).toEqual([]);
});

it('counts the unread tickets that are yours or nobody’s', async () => {
  const unread = async (who: number) => (await notificationsFor(test.db, who)).unread;
  const [annBefore, bobBefore] = [await unread(ann), await unread(bob)];
  const free = (await mail())!;
  const taken = (await mail())!;
  await assignConversation(test.db, taken.conversationId, { add: ann, by: ann });
  expect([await unread(ann), await unread(bob)]).toEqual([annBefore + 2, bobBefore + 1]);
  await markRead(test.db, ann, taken.conversationId, taken.messageId);
  await runActions(test.db, as(ann), free.conversationId, [{ type: 'set_status', status: 'spam' }]);
  expect([await unread(ann), await unread(bob)]).toEqual([annBefore, bobBefore]);
});

it('hands back a place to go on from that never passes an event too young to be complete', async () => {
  const { conversationId } = (await mail())!;
  await rulesRan();
  const first = await notificationsFor(test.db, ann);
  expect(first.items[0]).toMatchObject({ conversationId });
  // Still there, with the same id, so that whoever asks can tell.
  const second = await notificationsFor(test.db, ann, first.cursor);
  expect(second.items[0]!.id).toBe(first.items[0]!.id);
  await test.db.execute(sql`update events set created_at = now() - interval '2 minutes'`);
  const third = await notificationsFor(test.db, ann, second.cursor);
  expect(third.items[0]).toMatchObject({ conversationId });
  expect((await notificationsFor(test.db, ann, third.cursor)).items).toEqual([]);
});
