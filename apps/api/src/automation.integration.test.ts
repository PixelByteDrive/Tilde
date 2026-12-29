import {
  createAgent,
  createApiKey,
  createConversation,
  createMacro,
  getConversation,
  processNextEvent,
  storeIncoming,
} from '@tilde/db';
import { loadConfig } from '@tilde/shared/config';
import { EVERYTHING } from '@tilde/shared/permissions';
import { diskStorage } from '@tilde/storage';
import { sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { buildApp } from './app';

interface Row {
  id: number;
  name: string;
}
type Send = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
) => Promise<LightMyRequestResponse>;

let test: TestDb;
let root: string;
let redis: Redis;
let app: Awaited<ReturnType<typeof buildApp>>;
let ann: number;
let boss: Send;
let agent: Send;
let integration: Send;

beforeAll(async () => {
  test = await createTestDb();
  root = await mkdtemp(join(tmpdir(), 'tilde-automation-'));
  // Key ids repeat between test databases, and the rate limits of other files count by them.
  redis = new Redis(loadConfig().redisUrl, { keyPrefix: `${randomUUID()}:` });
  app = await buildApp({
    db: test.db,
    storage: diskStorage(root),
    redis,
    secretKey: 'k'.repeat(32),
    publicUrl: 'https://help.example.org',
  });

  const as = async (agentId: number | null): Promise<Send> => {
    const { key } = await createApiKey(test.db, { name: 'test', agentId, rateLimit: 1000 });
    const headers = { authorization: `Bearer ${key}` };
    return (method, url, payload) => app.inject({ method, url, headers, payload });
  };
  const add = (name: string, role: 'admin' | 'agent') =>
    createAgent(test.db, { email: `${randomUUID()}@example.com`, name, role });
  ann = (await add('Ann', 'admin')).id;
  boss = await as(ann);
  agent = await as((await add('Bob', 'agent')).id);
  integration = await as(null);
});
afterAll(async () => {
  await app?.close();
  redis?.disconnect();
  await test?.drop();
  await rm(root, { recursive: true, force: true });
});
beforeEach(async () => {
  await test.db.execute(sql`delete from rules`);
  await test.db.execute(sql`delete from macros`);
  await test.db.execute(sql`delete from views`);
});

const invoices = {
  name: 'Tag invoices',
  trigger: 'message.inbound',
  conditions: [{ field: 'subject', op: 'contains', value: 'invoice' }],
  actions: [{ type: 'add_tag', tag: 'billing' }],
};
const rules = async () => (await boss('GET', '/rules')).json().items as Row[];

it('keeps rules to admins', async () => {
  const { id } = (await boss('POST', '/rules', invoices)).json();
  for (const someone of [agent, integration]) {
    expect((await someone('GET', '/rules')).statusCode).toBe(403);
    expect((await someone('POST', '/rules', invoices)).statusCode).toBe(403);
    expect((await someone('PATCH', `/rules/${id}`, { enabled: false })).statusCode).toBe(403);
    expect((await someone('PUT', '/rules/order', { ids: [id] })).statusCode).toBe(403);
    expect((await someone('DELETE', `/rules/${id}`)).statusCode).toBe(403);
    expect((await someone('PATCH', '/macros/1', { name: 'x' })).statusCode).toBe(403);
  }
  expect(await rules()).toHaveLength(1);
});

it('creates, changes, turns off and deletes a rule', async () => {
  const created = await boss('POST', '/rules', invoices);
  expect(created.statusCode).toBe(201);
  expect(created.json()).toMatchObject({ ...invoices, enabled: true });
  const url = `/rules/${created.json().id}`;

  const off = await boss('PATCH', url, { enabled: false });
  expect(off.json()).toMatchObject({ ...invoices, enabled: false });
  const change = { name: 'Close invoices', actions: [{ type: 'set_status', status: 'closed' }] };
  expect((await boss('PATCH', url, change)).json()).toMatchObject({ ...change, enabled: false });
  expect(await rules()).toMatchObject([change]);

  expect((await boss('DELETE', url)).statusCode).toBe(204);
  expect((await boss('DELETE', url)).statusCode).toBe(404);
  expect((await boss('PATCH', url, { enabled: true })).statusCode).toBe(404);
  expect(await rules()).toEqual([]);
});

it('says what to fix in a rule that is not finished, and saves nothing', async () => {
  const refused = async (change: object, error: string) => {
    const answer = await boss('POST', '/rules', { ...invoices, ...change });
    expect(answer.json()).toEqual({ error: expect.stringContaining(error) });
    expect(answer.statusCode).toBe(400);
  };
  await refused({ name: ' ' }, 'Enter a name');
  await refused({ trigger: 'full.moon' }, 'Choose when the rule runs');
  await refused({ actions: [] }, 'Add at least one action');
  await refused({ conditions: [{ field: 'body', op: 'contains', value: ' ' }] }, 'Condition 1: ');
  await refused({ conditions: [{ field: 'password', op: 'is', value: 'x' }] }, 'Condition 1: ');
  await refused(
    { conditions: [...invoices.conditions, { field: 'status', op: 'is', value: 'asleep' }] },
    'Condition 2: Choose a status',
  );
  await refused(
    { conditions: [{ field: 'assigneeId', op: 'is', value: 999_999 }] },
    'Condition 1: Choose a person',
  );
  await refused(
    { conditions: [{ field: 'mailboxId', op: 'is_not', value: 999_999 }] },
    'Condition 1: Choose a mailbox',
  );
  const action = (value: object, error: string) =>
    refused({ actions: [...invoices.actions, value] }, `Action 2: ${error}`);
  await action({ type: 'reply', text: ' ' }, 'Write the text');
  await action({ type: 'explode' }, 'Choose what to do');
  await action({ type: 'add_assignee', agentId: 999_999 }, 'Choose a person');
  await action({ type: 'assign', assigneeId: 999_999 }, 'Choose a person');
  await action({ type: 'assign', teamId: 999_999 }, 'Choose a team');
  await action({ type: 'apply_macro', macroId: 999_999 }, 'Choose a macro');
  await action({ type: 'merge', targetId: 999_999 }, 'Enter the number of a ticket');
  await action({ type: 'snooze', minutes: 0 }, 'Enter how long');
  await action({ type: 'set_field', field: 'password', value: 'x' }, 'Choose a field');
  expect(await rules()).toEqual([]);

  const { id } = (await boss('POST', '/rules', invoices)).json();
  expect((await boss('PATCH', `/rules/${id}`, { actions: [] })).statusCode).toBe(400);
  expect((await boss('PATCH', `/rules/${id}`, {})).statusCode).toBe(400);
  expect(await rules()).toMatchObject([invoices]);
});

it('runs rules in the order they were put in', async () => {
  for (const name of ['first', 'second', 'third']) {
    await boss('POST', '/rules', { ...invoices, name });
  }
  const before = await rules();
  expect(before.map((r) => r.name)).toEqual(['first', 'second', 'third']);
  const [a, b, c] = before.map((r) => r.id);

  expect((await boss('PUT', '/rules/order', { ids: [c, a, b] })).statusCode).toBe(204);
  expect((await rules()).map((r) => r.name)).toEqual(['third', 'first', 'second']);
  // A new rule runs last.
  await boss('POST', '/rules', { ...invoices, name: 'fourth' });
  expect((await rules()).at(-1)!.name).toBe('fourth');

  // An order made from an old list would lose a rule, or name one twice.
  for (const ids of [
    [a, b, c],
    [a, a, b, c],
    [a, b, c, 999_999],
  ]) {
    expect((await boss('PUT', '/rules/order', { ids })).statusCode).toBe(409);
  }
  expect((await rules()).map((r) => r.name)).toEqual(['third', 'first', 'second', 'fourth']);
});

it('runs a rule made here on inbound mail, until it is turned off', async () => {
  const macro = (
    await boss('POST', '/macros', {
      name: 'Thank them',
      actions: [
        { type: 'add_assignee', agentId: ann },
        { type: 'reply', text: 'We have it' },
      ],
    })
  ).json();
  const rule = await boss('POST', '/rules', {
    ...invoices,
    actions: [...invoices.actions, { type: 'apply_macro', macroId: macro.id }],
  });

  const receive = async (subject: string) => {
    const { mailboxId } = await test.seed();
    const stored = await storeIncoming(test.db, {
      mailboxId,
      rfcMessageId: `<${randomUUID()}@example.org>`,
      direction: 'inbound',
      customer: { email: `${randomUUID()}@example.org`, name: null },
      conversationId: null,
      needsReview: false,
      subject,
      participants: [],
      message: {
        bodyText: 'Hello',
        bodyHtmlSanitized: null,
        rawMimeRef: 'mime/x',
        providerMessageId: '1',
      },
      attachments: [],
      importedAt: null,
      reopens: true,
      event: { automated: null },
    });
    const context = { storage: diskStorage(root), secretKey: 'k'.repeat(32) };
    while (await processNextEvent(test.db, context));
    const found = await getConversation(test.db, stored!.conversationId);
    return { tags: found!.tags, messages: found!.messages.map((m) => m.bodyText) };
  };

  const matched = { tags: ['billing'], messages: ['Hello', 'We have it'] };
  const untouched = { tags: [], messages: ['Hello'] };
  expect(await receive('Your INVOICE')).toEqual(matched);
  expect(await receive('Something else')).toEqual(untouched);
  await boss('PATCH', `/rules/${rule.json().id}`, { enabled: false });
  expect(await receive('Your invoice')).toEqual(untouched);
});

it('edits a macro, and keeps one that a rule still runs', async () => {
  const close = { name: 'Close', actions: [{ type: 'set_status', status: 'closed' }] };
  const macro = (await boss('POST', '/macros', close)).json();
  await createMacro(test.db, { admin: true, permissions: EVERYTHING }, 'Taken', close.actions);
  const url = `/macros/${macro.id}`;

  const actions = [{ type: 'add_tag', tag: 'done' }];
  expect((await boss('PATCH', url, { name: 'Finish', actions })).json()).toEqual({
    id: macro.id,
    name: 'Finish',
    actions,
  });
  expect((await boss('PATCH', '/macros/999999', { name: 'x' })).statusCode).toBe(404);
  const half = await boss('PATCH', url, { actions: [{ type: 'add_tag', tag: '' }] });
  expect(half.json()).toEqual({ error: 'Action 1: Enter a tag' });
  // A macro inside a macro could go round for ever.
  const nested = await boss('PATCH', url, { actions: [{ type: 'apply_macro', macroId: 1 }] });
  expect(nested.statusCode).toBe(400);
  for (const answer of [
    await boss('PATCH', url, { name: 'Taken' }),
    await boss('POST', '/macros', { ...close, name: 'Taken' }),
  ]) {
    expect(answer.statusCode).toBe(409);
    expect(answer.json().error).toContain('“Taken”');
  }

  const uses = { ...invoices, actions: [{ type: 'apply_macro', macroId: macro.id }] };
  const one = (await boss('POST', '/rules', { ...uses, name: 'One' })).json();
  const two = (await boss('POST', '/rules', { ...uses, name: 'Two', enabled: false })).json();
  const refused = await boss('DELETE', url);
  expect(refused.statusCode).toBe(409);
  expect(refused.json().error).toContain('“One” and “Two”');
  await boss('DELETE', `/rules/${one.id}`);
  await boss('PATCH', `/rules/${two.id}`, { actions: invoices.actions });
  expect((await boss('DELETE', url)).statusCode).toBe(204);
});

it('renames views: your own, and shared ones for admins', async () => {
  const save = async (as: Send, name: string, shared = false) =>
    (await as('POST', '/views', { name, filters: { status: ['open'] }, shared })).json() as Row;
  const mine = await save(agent, 'Mine only');
  const shared = await save(boss, 'Everyone', true);

  expect((await agent('PATCH', `/views/${mine.id}`, { name: 'Renamed' })).statusCode).toBe(200);
  expect((await agent('PATCH', `/views/${shared.id}`, { name: 'Hijacked' })).statusCode).toBe(404);
  expect((await agent('DELETE', `/views/${shared.id}`)).statusCode).toBe(404);
  expect((await boss('PATCH', `/views/${mine.id}`, { name: 'Peeked' })).statusCode).toBe(404);
  expect((await boss('PATCH', `/views/${shared.id}`, { name: 'Team' })).statusCode).toBe(200);
  expect((await boss('PATCH', `/views/${shared.id}`, { name: ' ' })).statusCode).toBe(400);

  const saved = (await agent('GET', '/views')).json().items.filter((v: Row) => v.id !== null);
  expect(saved).toMatchObject([
    { name: 'Renamed', shared: false },
    { name: 'Team', shared: true },
  ]);
});

it('points from a merged ticket to the one that replaced it', async () => {
  const { mailboxId, customerId } = await test.seed();
  const open = (subject: string) =>
    createConversation(test.db, { subject, mailboxId, customerId }).then((c) => c.id);
  const [from, into] = [await open('Twice'), await open('Once')];
  const actions = [{ type: 'merge', targetId: into }];
  expect((await agent('POST', `/conversations/${from}/actions`, { actions })).statusCode).toBe(204);
  expect((await agent('GET', `/conversations/${from}`)).json().mergedIntoId).toBe(into);
  const blank = { messageIds: [1], subject: '  ' };
  expect((await agent('POST', `/conversations/${into}/split`, blank)).statusCode).toBe(400);
});
