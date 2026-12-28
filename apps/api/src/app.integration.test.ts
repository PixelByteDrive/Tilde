import {
  addMessage,
  createAgent,
  createApiKey,
  createConversation,
  insertMailbox,
  messages,
  revokeApiKey,
} from '@tilde/db';
import { MAIL_ARRIVED, saveCredentials } from '@tilde/mailboxes';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage } from '@tilde/storage';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { buildApp } from './app';

const email = `${randomUUID()}@example.com`;
const password = 'correct horse battery';
let test: TestDb;
let root: string;
let redis: Redis;
let app: Awaited<ReturnType<typeof buildApp>>;
let agentId: number;
let conversationId: number;
let headers: { authorization: string };

beforeAll(async () => {
  test = await createTestDb();
  root = await mkdtemp(join(tmpdir(), 'tilde-api-'));
  redis = new Redis(loadConfig().redisUrl);
  app = await buildApp({
    db: test.db,
    storage: diskStorage(root),
    redis,
    secretKey: 'k'.repeat(32),
  });
  // Ids repeat between test databases, but rate limit counters live in the shared Redis.
  await redis.del(...(await redis.keys('rate:*')), 'unused');
  agentId = (await createAgent(test.db, { email, name: 'Ann', password })).id;
  const { mailboxId, customerId } = await test.seed();
  conversationId = (
    await createConversation(test.db, { subject: 'Printer', mailboxId, customerId })
  ).id;
  const { key } = await createApiKey(test.db, { name: 'test', agentId });
  headers = { authorization: `Bearer ${key}` };
});
afterAll(async () => {
  await app?.close();
  redis?.disconnect();
  await test?.drop();
  await rm(root, { recursive: true, force: true });
});

const get = (url: string) => app.inject({ url, headers });
const post = (url: string, payload: object) =>
  app.inject({ method: 'POST', url, headers, payload });

it('refuses strangers and revoked keys, but answers health and the API description', async () => {
  expect((await app.inject('/conversations')).statusCode).toBe(401);
  const { id, key } = await createApiKey(test.db, { name: 'old', agentId });
  await revokeApiKey(test.db, id);
  const revoked = await app.inject({ url: '/me', headers: { authorization: `Bearer ${key}` } });
  expect(revoked.statusCode).toBe(401);

  expect((await app.inject('/health')).json()).toEqual({ status: 'ok' });
  const description = (await app.inject('/openapi.json')).json();
  const body = description.paths['/conversations/{id}/replies'].post.requestBody;
  expect(body.content['application/json'].schema.properties.text.type).toBe('string');
});

it('signs in with a password and keeps the session in a locked-down cookie', async () => {
  const bad = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password: 'wrong' },
  });
  expect(bad.statusCode).toBe(401);
  const good = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password },
  });
  expect(good.statusCode).toBe(204);
  expect(String(good.headers['set-cookie'])).toMatch(/HttpOnly; SameSite=Strict/);
  const cookies = { tilde_session: good.cookies[0]!.value };
  expect((await app.inject({ url: '/me', cookies })).json().agent.name).toBe('Ann');
  await app.inject({ method: 'POST', url: '/auth/logout', cookies });
  expect((await app.inject({ url: '/me', cookies })).statusCode).toBe(401);
});

it('takes formatted replies and notes, cleaned, with a plain-text version', async () => {
  const { mailboxId, customerId } = await test.seed();
  const ticket = await createConversation(test.db, { subject: 'Rich', mailboxId, customerId });
  const url = `/conversations/${ticket.id}`;
  const html = '<p>Try <strong>this</strong></p><ul><li>first</li></ul><script>x()</script>';

  expect((await post(`${url}/replies`, { html })).statusCode).toBe(202);
  expect((await post(`${url}/notes`, { html })).statusCode).toBe(201);
  expect((await post(`${url}/replies`, { html: '<p></p>' })).statusCode).toBe(400);
  expect((await post(`${url}/notes`, {})).statusCode).toBe(400);

  const { items } = (await get(`${url}/messages`)).json();
  expect(items).toHaveLength(2);
  for (const message of items) {
    expect(message.bodyHtml).toBe('<p>Try <strong>this</strong></p><ul><li>first</li></ul>');
    expect(message.bodyText).toMatch(/^Try this\n+- first$/);
  }
});

it('works a ticket: list, reply, note, act, read', async () => {
  const listed = (await get('/conversations?view=Unclaimed')).json();
  expect(listed.items.map((i: { id: number }) => i.id)).toContain(conversationId);
  const url = `/conversations/${conversationId}`;

  const sent = await post(`${url}/replies`, { text: 'Unplug it', requestId: 'one' });
  expect(sent.statusCode).toBe(202);
  const noted = await post(`${url}/notes`, { text: 'Called them' });
  expect(noted.statusCode).toBe(201);
  const acted = await post(`${url}/actions`, {
    actions: [
      { type: 'assign', assigneeId: agentId },
      { type: 'add_tag', tag: 'vip' },
    ],
  });
  expect(acted.statusCode).toBe(204);
  expect((await post(`${url}/read`, { messageId: noted.json().id })).statusCode).toBe(204);

  expect((await get(url)).json()).toMatchObject({ assigneeIds: [agentId], tags: ['vip'] });
  const first = (await get(`${url}/messages?limit=1`)).json();
  const rest = (await get(`${url}/messages?cursor=${first.nextCursor}`)).json();
  expect([...first.items, ...rest.items].map((m) => m.direction)).toEqual(['outbound', 'note']);
  expect(first.items[0]).not.toHaveProperty('rawMimeRef');

  const views = (await get('/views')).json().items;
  expect(views.find((v: { name: string }) => v.name === 'Mine').count).toBe(1);
  expect((await get('/search?q=unplug')).json().items).toHaveLength(1);
});

it('says where each ticket stands, and filters and searches together', async () => {
  const { mailboxId, customerId } = await test.seed();
  const ticket = await createConversation(test.db, { subject: 'Staging', mailboxId, customerId });
  const url = `/conversations/${ticket.id}`;
  const stage = async () => (await get(url)).json().stage;
  const write = (direction: 'inbound' | 'outbound' | 'note', sentStatus?: 'sent' | 'failed') =>
    addMessage(test.db, ticket.id, {
      direction,
      bodyText: 'zebra',
      sentStatus,
      authorCustomerId: direction === 'inbound' ? customerId : null,
    });

  await write('inbound');
  await write('note');
  expect(await stage()).toBe('new');
  await write('outbound', 'failed');
  expect(await stage()).toBe('new');
  await write('outbound', 'sent');
  expect(await stage()).toBe('waiting');
  await write('inbound');
  await write('note');
  expect(await stage()).toBe('replied');

  const listed = (await get(`/conversations?customerId=${customerId}`)).json();
  expect(listed.items[0]).toMatchObject({ id: ticket.id, stage: 'replied' });
  const found = async (filter: string) => (await get(`/search?q=zebra${filter}`)).json().items;
  expect(await found('&status=open')).toHaveLength(1);
  expect(await found('&status=closed')).toHaveLength(0);
  expect(await found('&assignee=me')).toHaveLength(0);
});

it('starts a new ticket by writing to someone, once', async () => {
  const { mailboxId } = await test.seed();
  const mail = {
    mailboxId,
    to: 'Grace@Example.org',
    subject: 'Your order',
    html: '<p>It <b>shipped</b>.</p>',
    requestId: 'compose-1',
  };
  const first = await post('/conversations', mail);
  expect(first.statusCode).toBe(201);
  expect((await post('/conversations', mail)).json()).toEqual(first.json());

  const url = `/conversations/${first.json().id}`;
  expect((await get(url)).json()).toMatchObject({
    subject: 'Your order',
    status: 'open',
    stage: 'waiting',
    assigneeIds: [agentId],
    customer: { primaryEmail: 'grace@example.org' },
  });
  const { items } = (await get(`${url}/messages`)).json();
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ direction: 'outbound', sentStatus: 'queued' });
  const [row] = await test.db.select().from(messages).where(eq(messages.id, items[0].id));
  const outbox = JSON.parse((await diskStorage(root).get(row!.rawMimeRef!)).toString());
  expect(outbox).toMatchObject({ to: ['grace@example.org'], subject: 'Your order' });

  // Several mailboxes, so which one to send from has to be said.
  const vague = await post('/conversations', { ...mail, mailboxId: undefined, requestId: 'two' });
  expect(vague.statusCode).toBe(400);
  const listed = (await get('/mailboxes')).json().items;
  expect(listed.find((m: { id: number }) => m.id === mailboxId)).toEqual({
    id: mailboxId,
    address: expect.stringContaining('@'),
    transportType: 'smtp-imap',
    importing: false,
    lastActivity: expect.stringMatching(/^\d{4}-.*Z$/),
  });
});

it('says what was wrong without saying more than it should', async () => {
  expect((await get('/conversations/999999')).statusCode).toBe(404);
  expect((await get('/conversations?cursor=nonsense')).statusCode).toBe(400);
  expect((await post(`/conversations/${conversationId}/notes`, {})).statusCode).toBe(400);
  const unknown = await post(`/conversations/${conversationId}/actions`, {
    actions: [{ type: 'assign', assigneeId: 999_999 }],
  });
  expect(unknown.json()).toEqual({ error: 'Refers to something unknown' });
  expect((await post(`/messages/999999/retry`, {})).statusCode).toBe(409);
});

it('limits each key on its own', async () => {
  const { key } = await createApiKey(test.db, { name: 'small', agentId: null, rateLimit: 2 });
  const call = () => app.inject({ url: '/tags', headers: { authorization: `Bearer ${key}` } });
  const codes = [await call(), await call(), await call()];
  expect(codes.map((r) => r.statusCode)).toEqual([200, 200, 429]);
  expect(codes[2]!.headers['retry-after']).toBeDefined();
  expect((await get('/tags')).statusCode).toBe(200);
});

it('keeps managing people, macros and shared views to admins', async () => {
  const macro = { name: 'Close', actions: [{ type: 'set_status', status: 'closed' }] };
  const shared = { name: 'All', filters: {}, shared: true };
  expect((await post('/macros', macro)).statusCode).toBe(403);
  expect((await post('/views', shared)).statusCode).toBe(403);
  expect((await post('/views', { name: 'Mine only', filters: {} })).statusCode).toBe(201);

  const boss = await createAgent(test.db, {
    email: `${randomUUID()}@example.com`,
    name: 'Boss',
    password,
    role: 'admin',
  });
  const { key } = await createApiKey(test.db, { name: 'boss', agentId: boss.id });
  const as = { authorization: `Bearer ${key}` };
  const send = (method: 'POST' | 'PATCH', url: string, payload: object) =>
    app.inject({ method, url, headers: as, payload });

  expect((await send('POST', '/macros', macro)).statusCode).toBe(201);
  expect((await send('POST', '/views', shared)).statusCode).toBe(201);
  const demoted = await send('PATCH', `/agents/${boss.id}`, { role: 'agent' });
  expect(demoted.json()).toEqual({ error: 'The last admin cannot be made an agent' });
  expect((await send('PATCH', `/agents/${agentId}`, { role: 'admin' })).statusCode).toBe(200);
  expect((await post('/macros', { ...macro, name: 'Now allowed' })).statusCode).toBe(201);
});

it('lets an admin reset a password, and take access away and give it back', async () => {
  const add = async (name: string, role: 'admin' | 'agent') => {
    const person = { email: `${randomUUID()}@example.com`, name, password, role };
    const { id } = await createAgent(test.db, person);
    const { key } = await createApiKey(test.db, { name, agentId: id });
    return { ...person, id, headers: { authorization: `Bearer ${key}` } };
  };
  const boss = await add('Chief', 'admin');
  const bob = await add('Bob', 'agent');
  const change = (as: typeof boss, id: number, payload: object) =>
    app.inject({ method: 'PATCH', url: `/agents/${id}`, headers: as.headers, payload });
  const signIn = (secret: string) =>
    app.inject({ method: 'POST', url: '/auth/login', payload: { ...bob, password: secret } });

  const { tilde_session } = Object.fromEntries(
    (await signIn(password)).cookies.map((c) => [c.name, c.value]),
  );
  const session = { url: '/me', cookies: { tilde_session: tilde_session! } };
  expect((await app.inject(session)).statusCode).toBe(200);

  expect((await change(bob, boss.id, { password: null })).statusCode).toBe(403);
  expect((await change(boss, bob.id, { password: 'short' })).statusCode).toBe(400);
  expect((await change(boss, bob.id, {})).statusCode).toBe(400);
  expect((await change(boss, 999_999, { password: null })).statusCode).toBe(404);

  const next = 'another long password';
  expect((await change(boss, bob.id, { password: next })).statusCode).toBe(204);
  expect((await app.inject(session)).statusCode).toBe(401);
  expect((await signIn(password)).statusCode).toBe(401);
  expect((await signIn(next)).statusCode).toBe(204);

  const hasAccess = async () => {
    const { items } = (await app.inject({ url: '/agents', headers: boss.headers })).json();
    return items.find((a: { id: number }) => a.id === bob.id).hasAccess;
  };
  expect(await hasAccess()).toBe(true);
  expect((await change(boss, bob.id, { password: null })).statusCode).toBe(204);
  expect(await hasAccess()).toBe(false);
  expect((await signIn(next)).statusCode).toBe(401);
  expect((await app.inject({ url: '/me', headers: bob.headers })).statusCode).toBe(401);
  expect((await change(boss, bob.id, { password: next })).statusCode).toBe(204);
  expect((await signIn(next)).statusCode).toBe(204);

  // Admins without access do not count as someone who can still run the desk.
  const { items } = (await app.inject({ url: '/agents', headers: boss.headers })).json();
  for (const { id, role } of items) {
    if (role === 'admin' && id !== boss.id) await change(boss, id, { password: null });
  }
  expect((await change(boss, boss.id, { password: null })).statusCode).toBe(409);
  expect((await change(boss, boss.id, { role: 'agent' })).statusCode).toBe(409);
});

it('connects a mailbox once its settings work, for admins only', async () => {
  const { id } = await createAgent(test.db, {
    email: `${randomUUID()}@example.com`,
    name: 'Mail admin',
    password,
    role: 'admin',
  });
  const { key } = await createApiKey(test.db, { name: 'mail', agentId: id });
  const as = { authorization: `Bearer ${key}` };
  const connect = (payload: object, headers = as) =>
    app.inject({ method: 'POST', url: '/mailboxes', headers, payload });
  const address = `${randomUUID()}@example.com`;
  const local = { host: '127.0.0.1', security: 'none' };
  const good = {
    type: 'smtp-imap',
    address,
    password: 'secret',
    imap: { ...local, port: 3143 },
    smtp: { ...local, port: 1026 },
  };
  const count = async () => (await app.inject({ url: '/mailboxes', headers: as })).json().items;
  const before = (await count()).length;

  const { key: other } = await createApiKey(test.db, { name: 'integration', agentId: null });
  expect((await connect(good, { authorization: `Bearer ${other}` })).statusCode).toBe(403);
  const plain = { ...good, imap: { ...good.imap, host: 'mail.example.com' } };
  expect((await connect(plain)).statusCode).toBe(400);
  const closed = await connect({ ...good, imap: { ...good.imap, port: 1 } });
  expect(closed.json()).toEqual({
    error: 'Cannot reach the IMAP server. Check its name and port.',
  });
  expect(await count()).toHaveLength(before);

  expect((await connect(good)).statusCode).toBe(201);
  const again = await connect(good);
  expect(again.statusCode).toBe(409);
  expect(again.json()).toEqual({ error: `${address} is already connected` });
  const saved = (await count()).find((m: { address: string }) => m.address === address);
  expect(saved).toEqual({
    id: expect.any(Number),
    address,
    transportType: 'smtp-imap',
    importing: false,
    lastActivity: null,
  });
  const receiving = await app.inject({ url: `/mailboxes/${saved.id}/receiving`, headers: as });
  expect(receiving.statusCode).toBe(409);
});

it('wakes the worker for a signed Resend webhook, and nothing else', async () => {
  const storage = diskStorage(root);
  const secretKey = 'k'.repeat(32);
  const signingKey = Buffer.from('a resend signing key');
  const address = `${randomUUID()}@example.com`;
  const { id } = await insertMailbox(test.db, {
    address,
    transportType: 'resend',
    credentialsRef: await saveCredentials(storage, secretKey, { address, apiKey: 're_test' }),
  });
  const heard: string[] = [];
  const listener = new Redis(loadConfig().redisUrl);
  listener.on('message', (_channel, message) => heard.push(message));
  await listener.subscribe(MAIL_ARRIVED);

  const body = '{"type":"email.received"}';
  const send = (time = Math.floor(Date.now() / 1000), payload = body) =>
    app.inject({
      method: 'POST',
      url: `/inbound/resend/${id}`,
      payload,
      headers: {
        'content-type': 'application/json',
        'svix-id': 'msg_1',
        'svix-timestamp': String(time),
        'svix-signature': `v1,${createHmac('sha256', signingKey)
          .update(`msg_1.${time}.${body}`)
          .digest('base64')}`,
      },
    });

  // No secret saved yet.
  expect((await send()).statusCode).toBe(401);
  const { id: adminId } = await createAgent(test.db, {
    email: `${randomUUID()}@example.com`,
    name: 'Hook admin',
    password,
    role: 'admin',
  });
  const { key } = await createApiKey(test.db, { name: 'hook', agentId: adminId });
  const save = (secret: string) =>
    app.inject({
      method: 'PUT',
      url: `/mailboxes/${id}/webhook`,
      headers: { authorization: `Bearer ${key}` },
      payload: { secret },
    });
  expect((await save('nonsense')).statusCode).toBe(400);
  expect((await save(`whsec_${signingKey.toString('base64')}`)).statusCode).toBe(204);

  expect((await send(undefined, '{"type":"forged"}')).statusCode).toBe(401);
  expect((await send(Math.floor(Date.now() / 1000) - 3600)).statusCode).toBe(401);
  expect((await send()).statusCode).toBe(204);
  await expect.poll(() => heard).toEqual([String(id)]);
  listener.disconnect();
});
