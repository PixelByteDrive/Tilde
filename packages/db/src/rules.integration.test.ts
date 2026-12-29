import type { Storage } from '@tilde/storage';
import { eq, sql } from 'drizzle-orm';
import { EVERYTHING } from '@tilde/shared/permissions';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { runMacro } from './actions';
import { createMacro, createRule } from './automation';
import { createAgent } from './auth';
import { createConversation, getConversation } from './conversations';
import { storeIncoming } from './incoming';
import { processNextEvent } from './rules';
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
const context = { storage, secretKey: 'k'.repeat(32) };

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(() => test?.drop());
beforeEach(async () => {
  await test.db.execute(sql`delete from rules`);
  await test.db.execute(sql`delete from events`);
});

async function mail(body: string, automated: string | null = null) {
  const { mailboxId } = await test.seed();
  const stored = await storeIncoming(test.db, {
    mailboxId,
    rfcMessageId: `<${randomUUID()}@example.org>`,
    direction: 'inbound',
    customer: { email: `${randomUUID()}@example.org`, name: null },
    conversationId: null,
    needsReview: false,
    subject: 'Invoice',
    participants: [],
    message: {
      bodyText: body,
      bodyHtmlSanitized: null,
      rawMimeRef: 'mime/x',
      providerMessageId: '1',
    },
    attachments: [],
    importedAt: null,
    reopens: true,
    event: { automated },
  });
  return stored!.conversationId;
}

const drain = async () => {
  while (await processNextEvent(test.db, context));
};

const outcome = async (id: number) => {
  const found = await getConversation(test.db, id);
  return {
    status: found!.status,
    tags: found!.tags,
    messages: found!.messages.map((m) => [m.direction, m.bodyText]),
  };
};

const billing = () =>
  createMacro(test.db, { admin: true, permissions: EVERYTHING }, `billing ${randomUUID()}`, [
    { type: 'add_tag', tag: 'billing' },
    { type: 'reply', text: 'We are on it' },
    { type: 'set_status', status: 'closed' },
  ]);

const onMail = (actions: unknown, conditions: unknown = [], position = 1) =>
  createRule(test.db, {
    name: 'r',
    trigger: 'message.inbound',
    conditions,
    actions,
    position,
  });

it('a rule applying a macro gives the same result as running it by hand', async () => {
  const macro = await billing();
  await onMail(
    [{ type: 'apply_macro', macroId: macro.id }],
    [{ field: 'body', op: 'contains', value: 'charged' }],
  );

  const byRule = await mail('I was charged twice');
  await drain();

  const byHand = await mail('Nothing to match');
  const agent = await createAgent(test.db, { email: `${randomUUID()}@example.com`, name: 'Ann' });
  await runMacro(
    test.db,
    { ...context, agentId: agent.id, permissions: EVERYTHING },
    macro.id,
    byHand,
  );

  const [a, b] = [await outcome(byRule), await outcome(byHand)];
  expect(a.status).toBe('closed');
  expect([a.status, a.tags]).toEqual([b.status, b.tags]);
  expect(a.messages.slice(1)).toEqual(b.messages.slice(1));
});

it('never answers automated mail, and marks the reply it does send as automatic', async () => {
  await onMail([{ type: 'reply', text: 'Got it' }]);
  const robot = await mail('Out of office', 'auto-reply');
  const person = await mail('Hello');
  await drain();

  expect((await outcome(robot)).messages).toHaveLength(1);
  const [, reply] = (await getConversation(test.db, person))!.messages;
  const sent = JSON.parse(files.get(reply!.rawMimeRef!)!.toString());
  expect(sent.autoSubmitted).toBe(true);
});

it('a failing rule leaves nothing behind and does not stop the next', async () => {
  const { mailboxId, customerId } = await test.seed();
  const gone = await createConversation(test.db, { subject: 'Gone', mailboxId, customerId });
  await onMail([
    { type: 'add_tag', tag: 'half' },
    { type: 'merge', targetId: gone.id },
  ]);
  await test.db.delete(s.conversations).where(eq(s.conversations.id, gone.id));
  await onMail([{ type: 'add_tag', tag: 'next' }], [], 2);
  const id = await mail('Hi');
  await drain();
  expect((await outcome(id)).tags).toEqual(['next']);
});

it('stops rules that feed each other', async () => {
  for (const [from, to] of [
    ['open', 'closed'],
    ['closed', 'open'],
  ]) {
    await createRule(test.db, {
      name: `${from} to ${to}`,
      trigger: 'conversation.updated',
      conditions: [{ field: 'status', op: 'is', value: from }],
      actions: [{ type: 'set_status', status: to }],
      position: 1,
    });
  }
  const { mailboxId, customerId } = await test.seed();
  const { id } = await createConversation(test.db, { subject: 'Loop', mailboxId, customerId });
  await test.db
    .insert(s.events)
    .values({ type: 'conversation.updated', payload: { conversationId: id } });
  await drain();

  const runs = await test.db.select().from(s.events).where(eq(s.events.type, 'rule.executed'));
  expect(runs).toHaveLength(10);
});

it('refuses to save a rule it could not run', async () => {
  await expect(onMail([{ type: 'nope' }])).rejects.toThrow();
  await expect(onMail([], [{ field: 'nope', op: 'is', value: 'x' }])).rejects.toThrow();
});
