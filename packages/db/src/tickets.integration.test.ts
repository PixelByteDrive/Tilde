import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addMessage,
  createConversation,
  getConversation,
  markRead,
  mergeConversations,
  unreadConversationIds,
} from './conversations';
import { createAgent } from './auth';
import * as s from './schema';
import { createTestDb, type TestDb } from './testing';
import {
  assignConversation,
  snoozeConversation,
  splitConversation,
  wakeDueConversations,
} from './tickets';

let test: TestDb;
let mailboxId: number;
let customerId: number;
beforeAll(async () => {
  test = await createTestDb();
  ({ mailboxId, customerId } = await test.seed());
});
beforeEach(async () => {
  await test.db.delete(s.events);
});
afterAll(() => test?.drop());

const conversation = () =>
  createConversation(test.db, {
    subject: 'S',
    mailboxId,
    customerId,
    participants: [{ address: 'ada@example.org', role: 'from' }],
  });

const inbound = (conversationId: number, rfcMessageId?: string) =>
  addMessage(test.db, conversationId, {
    direction: 'inbound',
    authorCustomerId: customerId,
    rfcMessageId,
  });

const agent = async () => {
  const row = await createAgent(test.db, {
    email: `agent-${Math.random()}@example.com`,
    name: 'A',
  });
  return row.id;
};

const eventTypes = async () =>
  (await test.db.select().from(s.events).orderBy(asc(s.events.id))).map((e) => e.type);

it('assigns several people, one at a time or all at once, keeping the team', async () => {
  const { db } = test;
  const { id } = await conversation();
  const [first, second] = [await agent(), await agent()];
  const [team] = await db.insert(s.teams).values({ name: 'Billing' }).returning();

  await assignConversation(db, id, { teamId: team!.id });
  await assignConversation(db, id, { add: first });
  expect(await assignConversation(db, id, { add: second })).toMatchObject({
    assigneeIds: [first, second],
    teamId: team!.id,
  });
  // Nothing changes, so nothing is recorded.
  await assignConversation(db, id, { add: first });
  expect(await assignConversation(db, id, { remove: first })).toMatchObject({
    assigneeIds: [second],
  });
  expect(await assignConversation(db, id, { assigneeId: first })).toMatchObject({
    assigneeIds: [first],
  });
  expect(await assignConversation(db, id, { assigneeId: null })).toMatchObject({
    assigneeIds: [],
    teamId: team!.id,
  });
  expect(await eventTypes()).toEqual(Array(6).fill('conversation.assigned'));
});

describe('snooze', () => {
  it('refuses a time that is not in the future', async () => {
    const { id } = await conversation();
    const now = new Date();
    for (const until of [now, new Date(now.getTime() - 1), new Date('nonsense')]) {
      await expect(snoozeConversation(test.db, id, until, now)).rejects.toThrow('future');
    }
    expect(await eventTypes()).toEqual([]);
  });

  it('wakes only what is due, once, even when two workers run together', async () => {
    const { db } = test;
    const soon = new Date(Date.now() + 60_000);
    const later = new Date(Date.now() + 3_600_000);
    const due: number[] = [];
    for (let i = 0; i < 5; i++) due.push((await conversation()).id);
    for (const id of due) await snoozeConversation(db, id, soon);
    const { id: notDue } = await conversation();
    await snoozeConversation(db, notDue, later);
    await db.delete(s.events);

    const runs = await Promise.all([
      wakeDueConversations(db, soon, 2),
      wakeDueConversations(db, soon, 2),
    ]);

    expect(runs.flat().sort((a, b) => a - b)).toEqual(due);
    expect(await eventTypes()).toEqual(Array(5).fill('conversation.status_changed'));
    expect(await getConversation(db, notDue)).toMatchObject({ status: 'snoozed' });
  });
});

describe('split', () => {
  it('moves messages, Message-IDs, participants and read state', async () => {
    const { db } = test;
    const { id } = await conversation();
    const first = await inbound(id, '<split-1@example.org>');
    const second = await inbound(id, '<split-2@example.org>');
    const third = await inbound(id, '<split-3@example.org>');
    const reader = await agent();
    const stranger = await agent();
    await markRead(db, reader, id, second.id);
    await db.delete(s.events);

    const created = await splitConversation(db, id, [third.id, second.id], { subject: 'New' });

    const source = await getConversation(db, id);
    const target = await getConversation(db, created.id);
    expect(source!.messages.map((m) => m.id)).toEqual([first.id]);
    expect(target!.messages.map((m) => m.id)).toEqual([second.id, third.id]);
    expect(source!.lastMessageAt).toEqual(first.createdAt);
    expect(target!.lastMessageAt).toEqual(third.createdAt);
    expect(target).toMatchObject({ subject: 'New', status: 'open', customerId });
    expect(target!.participants).toMatchObject([{ address: 'ada@example.org' }]);
    const [moved] = await db
      .select()
      .from(s.messageIds)
      .where(eq(s.messageIds.rfcMessageId, '<split-3@example.org>'));
    expect(moved!.conversationId).toBe(created.id);
    expect(await unreadConversationIds(db, reader, [id, created.id])).toEqual([created.id]);
    expect(await unreadConversationIds(db, stranger, [id, created.id])).toEqual([id, created.id]);
    expect(await eventTypes()).toEqual(['conversation.split']);
  });

  it('refuses every message, no message, and messages from elsewhere', async () => {
    const { db } = test;
    const { id } = await conversation();
    const only = await inbound(id);
    const other = await inbound((await conversation()).id);
    const before = await db.select({ n: sql<number>`count(*)` }).from(s.conversations);

    await expect(splitConversation(db, id, [only.id, only.id])).rejects.toThrow('every message');
    expect(() => splitConversation(db, id, [])).toThrow('at least one');
    await expect(splitConversation(db, id, [other.id])).rejects.toThrow('Not every message');
    expect(await db.select({ n: sql<number>`count(*)` }).from(s.conversations)).toEqual(before);
  });
});

it('records an event for a merge', async () => {
  const { id: source } = await conversation();
  const { id: target } = await conversation();
  await mergeConversations(test.db, source, target);

  const [event] = await test.db.select().from(s.events);
  expect(event).toMatchObject({
    type: 'conversation.merged',
    payload: { conversationId: source, targetId: target },
  });
});
