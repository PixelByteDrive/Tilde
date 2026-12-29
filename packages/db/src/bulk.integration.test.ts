import { EVERYTHING } from '@tilde/shared/permissions';
import { asc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createAgent } from './auth';
import { type BulkChange, type BulkUndo, changeMany, undoMany } from './bulk';
import {
  addMessage,
  createConversation,
  getConversation,
  markRead,
  markUnread,
  mergeConversations,
  unreadConversationIds,
} from './conversations';
import * as s from './schema';
import { createTestDb, type TestDb } from './testing';
import { assignConversation, assigneesOf, snoozeConversation } from './tickets';
import { changeStatus } from './status';

let test: TestDb;
let ann: number;
let bob: number;
let mailboxId: number;
let customerId: number;
beforeAll(async () => {
  test = await createTestDb();
  ({ mailboxId, customerId } = await test.seed());
  ann = (await createAgent(test.db, { email: 'ann@example.com', name: 'Ann' })).id;
  bob = (await createAgent(test.db, { email: 'bob@example.com', name: 'Bob' })).id;
});
afterAll(() => test?.drop());

const context = () => ({
  storage: { put: async () => randomUUID(), get: async () => Buffer.from('') },
  secretKey: 'k'.repeat(32),
  agentId: ann,
  permissions: EVERYTHING,
});
async function ticket(messages = 1) {
  const { id } = await createConversation(test.db, { subject: 'S', mailboxId, customerId });
  for (let n = 0; n < messages; n++) {
    await addMessage(test.db, id, { direction: 'inbound', authorCustomerId: customerId });
  }
  return id;
}
const change = (ids: number[], what: BulkChange) => changeMany(test.db, context(), ids, what);
const act = (ids: number[], ...actions: Extract<BulkChange, { actions: unknown }>['actions']) =>
  change(ids, { actions });
const undo = (results: Awaited<ReturnType<typeof change>>) =>
  undoMany(
    test.db,
    context(),
    // As it comes back from a browser.
    JSON.parse(JSON.stringify(results.flatMap((r) => r.undo ?? []))) as BulkUndo[],
  );
const state = async (id: number) => {
  const { status, snoozedUntil, tags } = (await getConversation(test.db, id))!;
  const unread = (await unreadConversationIds(test.db, ann, [id])).length > 0;
  return { status, snoozedUntil, tags, unread, assigneeIds: await assigneesOf(test.db, id) };
};

it('changes what it can, and says of each ticket why it could not', async () => {
  const [open, resolved, gone, target] = [
    await ticket(),
    await ticket(),
    await ticket(),
    await ticket(),
  ];
  await changeStatus(test.db, resolved, { type: 'close' });
  await mergeConversations(test.db, gone, target);
  const results = await act([open, resolved, gone, 999_999, open], {
    type: 'snooze',
    minutes: 60,
  });
  expect(results.map(({ id, ok, error }) => ({ id, ok, error }))).toEqual([
    { id: open, ok: true, error: undefined },
    { id: resolved, ok: false, error: 'Cannot snooze a resolved ticket' },
    { id: gone, ok: false, error: 'It was merged into another ticket' },
    { id: 999_999, ok: false, error: 'Conversation 999999 not found' },
  ]);
  expect((await state(open)).status).toBe('snoozed');
  expect((await state(target)).status).toBe('open');
  const unknown = await act([open], { type: 'add_assignee', agentId: 999_999 });
  expect(unknown[0]).toMatchObject({ ok: false, error: 'Refers to something unknown' });
});

it('records a change like any other, with who made it', async () => {
  const id = await ticket();
  await act([id], { type: 'add_assignee', agentId: bob });
  const recorded = await test.db.select().from(s.events).orderBy(asc(s.events.id));
  expect(recorded.at(-1)).toMatchObject({
    type: 'conversation.assigned',
    payload: { conversationId: id, assigneeIds: [bob], byAgentId: ann },
  });
});

it('puts everything back exactly as it was', async () => {
  const [open, snoozed, resolved, spam, trashed] = [
    await ticket(),
    await ticket(2),
    await ticket(),
    await ticket(),
    await ticket(),
  ];
  const ids = [open, snoozed, resolved, spam, trashed];
  await snoozeConversation(test.db, snoozed, new Date(Date.now() + 5 * 3_600_000));
  await changeStatus(test.db, resolved, { type: 'close' });
  await changeStatus(test.db, spam, { type: 'spam' });
  await changeStatus(test.db, trashed, { type: 'trash' });
  await assignConversation(test.db, open, { add: ann });
  await assignConversation(test.db, open, { add: bob });
  await act([snoozed], { type: 'add_tag', tag: 'vip' });
  const [message] = await test.db
    .select()
    .from(s.messages)
    .where(eq(s.messages.conversationId, snoozed))
    .orderBy(asc(s.messages.id));
  // Half read.
  await markRead(test.db, ann, snoozed, message!.id);
  const all = async () => Promise.all(ids.map(state));
  const before = await all();

  const changes: BulkChange[] = [
    { actions: [{ type: 'set_status', status: 'trash' }] },
    { actions: [{ type: 'set_status', status: 'open' }] },
    { actions: [{ type: 'set_status', status: 'closed' }] },
    { actions: [{ type: 'snooze', minutes: 30 }] },
    { actions: [{ type: 'assign', assigneeId: null }] },
    { actions: [{ type: 'add_assignee', agentId: ann }] },
    { actions: [{ type: 'add_tag', tag: 'vip' }] },
    { actions: [{ type: 'remove_tag', tag: 'vip' }] },
    { read: true },
    { read: false },
  ];
  for (const what of changes) {
    const results = await change(ids, what);
    expect(results.some((r) => r.ok)).toBe(true);
    expect((await undo(results)).every((r) => r.ok)).toBe(true);
    expect(await all(), JSON.stringify(what)).toEqual(before);
  }
});

it('leaves a ticket alone that has changed since', async () => {
  const [one, two] = [await ticket(), await ticket()];
  const results = await act([one, two], { type: 'set_status', status: 'closed' });
  await changeStatus(test.db, one, { type: 'inbound' });
  await act([one], { type: 'set_status', status: 'spam' });
  const undone = await undo(results);
  expect(undone).toMatchObject([
    { id: one, ok: false, error: 'It has changed since' },
    { id: two, ok: true },
  ]);
  expect((await state(one)).status).toBe('spam');
  // Nothing happened, so there is nothing to undo.
  const same = await act([two], { type: 'set_status', status: 'open' });
  expect(same).toEqual([{ id: two, ok: true }]);
});

it('marks a ticket unread for one person, at the last message someone else wrote', async () => {
  const id = await ticket();
  const last = await addMessage(test.db, id, { direction: 'note', authorAgentId: ann });
  const unread = async (who: number) =>
    (await unreadConversationIds(test.db, who, [id])).length > 0;
  await markRead(test.db, ann, id, last.id);
  await markRead(test.db, bob, id, last.id);
  await markUnread(test.db, ann, id);
  expect([await unread(ann), await unread(bob)]).toEqual([true, false]);
  await markRead(test.db, ann, id, last.id);
  expect(await unread(ann)).toBe(false);

  const { id: own } = await createConversation(test.db, { subject: 'S', mailboxId, customerId });
  await addMessage(test.db, own, { direction: 'note', authorAgentId: ann });
  await expect(markUnread(test.db, ann, own)).rejects.toThrow('nobody else has written');
});
