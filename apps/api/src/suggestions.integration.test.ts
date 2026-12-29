import type { Drafter, DraftRequest } from '@tilde/core';
import {
  addMessage,
  addNote,
  createAgent,
  createApiKey,
  createConversation,
  events,
  getConversation,
  listMessages,
  splitConversation,
  unreadConversationIds,
} from '@tilde/db';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage } from '@tilde/storage';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { buildApp } from './app';

const secretKey = 'k'.repeat(32);
let test: TestDb;
let root: string;
let redis: Redis;
let app: Awaited<ReturnType<typeof buildApp>>;
let session: Record<string, string>;
let key: string;
let agentId: number;
let asked: DraftRequest;
let answer: () => Promise<string>;
const drafter: Drafter = {
  draft: (request) => {
    asked = request;
    return answer();
  },
};

beforeAll(async () => {
  test = await createTestDb();
  root = await mkdtemp(join(tmpdir(), 'tilde-suggestions-'));
  redis = new Redis(loadConfig().redisUrl, { keyPrefix: `${randomUUID()}:` });
  app = await buildApp({
    db: test.db,
    storage: diskStorage(root),
    redis,
    secretKey,
    publicUrl: 'https://help.example.org',
    drafter,
  });
  const password = 'correct horse battery';
  agentId = (await createAgent(test.db, { email: 'ann@example.com', name: 'Ann', password })).id;
  key = (await createApiKey(test.db, { name: 'ann', agentId })).key;
  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: 'ann@example.com', password },
  });
  session = { tilde_session: login.cookies[0]!.value };
});
afterAll(async () => {
  await app?.close();
  redis?.disconnect();
  await test?.drop();
  await rm(root, { recursive: true, force: true });
});

/** A ticket with a customer's question and an internal note. */
async function ticket() {
  const { mailboxId, customerId } = await test.seed();
  const { id } = await createConversation(test.db, { subject: 'Printer', mailboxId, customerId });
  await addMessage(test.db, id, {
    direction: 'inbound',
    authorCustomerId: customerId,
    bodyText: 'It will not print.',
  });
  await addNote(test.db, { conversationId: id, agentId, text: 'Known bug, keep quiet.' });
  return id;
}

const call = (method: 'POST' | 'DELETE' | 'GET', url: string, payload?: object) =>
  app.inject({ method, url, cookies: session, payload });
const suggest = async (id: number, text = 'Turn it off and on.') => {
  answer = async () => text;
  const response = await call('POST', `/conversations/${id}/suggestions`, {});
  expect(response.statusCode).toBe(201);
  return response.json().id as number;
};
const thread = async (id: number) => (await listMessages(test.db, id, { limit: 50 })).items;

it('keeps a suggestion on the ticket without it counting as anything said', async () => {
  const id = await ticket();
  const before = await getConversation(test.db, id);
  const messageId = await suggest(id);

  expect(asked.messages.map((m) => [m.from, m.text])).toEqual([['customer', 'It will not print.']]);
  expect((await thread(id)).at(-1)).toMatchObject({
    id: messageId,
    sentStatus: 'draft',
    author: null,
    bodyText: 'Turn it off and on.',
  });
  const after = await getConversation(test.db, id);
  expect(after!.lastMessageAt).toEqual(before!.lastMessageAt);
  expect((await call('GET', `/conversations/${id}`)).json().stage).toBe('new');
  expect((await call('GET', '/search?q=Turn')).json().items).toEqual([]);

  // Reading what is there leaves nothing unread.
  const [question] = await thread(id);
  await call('POST', `/conversations/${id}/read`, { messageId: question!.id });
  expect(await unreadConversationIds(test.db, agentId, [id])).toEqual([]);

  // Nor is it what a drafter is told next time, and there is only ever one.
  await suggest(id, 'Try another cable.');
  expect(asked.messages).toHaveLength(1);
  expect((await thread(id)).filter((m) => m.sentStatus === 'draft')).toHaveLength(1);
});

it('cannot be forwarded, retried or split off', async () => {
  const id = await ticket();
  const messageId = await suggest(id, 'SECRET SUGGESTION');
  const forwarded = await call('POST', `/conversations/${id}/forward`, {});
  expect(forwarded.statusCode).toBeLessThan(300);
  expect(forwarded.body).not.toContain('SECRET SUGGESTION');
  await expect(splitConversation(test.db, id, [messageId])).rejects.toThrow();
  const retried = await call('POST', `/messages/${messageId}/retry`, {});
  expect(retried.statusCode).toBeGreaterThanOrEqual(400);
  expect((await thread(id)).at(-1)!.sentStatus).toBe('draft');
});

it('goes out only when a signed-in person approves it, once', async () => {
  const id = await ticket();
  const messageId = await suggest(id);
  const url = `/messages/${messageId}/approve`;

  const byKey = await app.inject({
    method: 'POST',
    url,
    headers: { authorization: `Bearer ${key}` },
    payload: {},
  });
  expect(byKey.statusCode).toBe(403);

  const [first, second] = await Promise.all([call('POST', url, {}), call('POST', url, {})]);
  expect([first.statusCode, second.statusCode].sort()).toEqual([202, 409]);
  const sent = (await thread(id)).filter((m) => m.direction === 'outbound');
  expect(sent).toMatchObject([
    { sentStatus: 'queued', authorAgentId: agentId, bodyText: 'Turn it off and on.' },
  ]);
});

it('can be reworded on the way out, or thrown away', async () => {
  const id = await ticket();
  const reworded = await suggest(id);
  await call('POST', `/messages/${reworded}/approve`, { text: 'Please restart it.' });
  expect((await thread(id)).at(-1)!.bodyText).toBe('Please restart it.');

  const thrown = await suggest(id);
  expect((await call('DELETE', `/messages/${thrown}/suggestion`)).statusCode).toBe(204);
  expect((await call('DELETE', `/messages/${thrown}/suggestion`)).statusCode).toBe(409);
  const types = (await test.db.select().from(events)).map((e) => e.type);
  expect(types).toContain('message.draft_discarded');
});

it('says so when the drafter fails, and keeps nothing', async () => {
  const id = await ticket();
  answer = async () => {
    throw new Error('It will not print.');
  };
  expect((await call('POST', `/conversations/${id}/suggestions`, {})).statusCode).toBe(502);
  expect((await thread(id)).some((m) => m.sentStatus === 'draft')).toBe(false);
});
