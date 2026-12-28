import { createAgent, createApiKey, createConversation } from '@tilde/db';
import type { Draft } from '@tilde/shared';
import { MAX_FILE_BYTES } from '@tilde/shared/files';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage } from '@tilde/storage';
import { Redis } from 'ioredis';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { buildApp } from './app';

let test: TestDb;
let root: string;
let redis: Redis;
let app: Awaited<ReturnType<typeof buildApp>>;
let port: number;
let ann: Record<string, string>;
let bob: Record<string, string>;
let shop: Record<string, string>;

beforeAll(async () => {
  test = await createTestDb();
  root = await mkdtemp(join(tmpdir(), 'tilde-writing-'));
  // Ids repeat between test databases, so rate limits are counted apart from other tests'.
  redis = new Redis(loadConfig().redisUrl, { db: 7 });
  app = await buildApp({
    db: test.db,
    storage: diskStorage(root),
    redis,
    secretKey: 'k'.repeat(32),
    publicUrl: 'https://help.example.org',
  });
  // Uploads are streamed, which only a real connection shows.
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  await redis.del(...(await redis.keys('rate:*')), 'unused');
  const keyFor = async (agentId: number | null) => ({
    authorization: `Bearer ${(await createApiKey(test.db, { name: 'k', agentId, rateLimit: 1000 })).key}`,
  });
  const agent = async (name: string) =>
    (await createAgent(test.db, { email: `${name}@example.com`, name })).id;
  ann = await keyFor(await agent('ann'));
  bob = await keyFor(await agent('bob'));
  shop = await keyFor(null);
});
afterAll(async () => {
  await app?.close();
  redis?.disconnect();
  await test?.drop();
  await rm(root, { recursive: true, force: true });
});

const call = (
  headers: Record<string, string>,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) => app.inject({ method, url, headers, payload });

const upload = (
  headers: Record<string, string>,
  name: string,
  body: RequestInit['body'],
  type = 'image/png',
) =>
  fetch(`http://127.0.0.1:${port}/uploads?filename=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { ...headers, 'content-type': type },
    body,
  });
const uploaded = async (...args: Parameters<typeof upload>) => {
  const response = await upload(...args);
  expect(response.status).toBe(201);
  return (await response.json()) as { id: number; filename: string; size: number };
};

async function ticket() {
  const { mailboxId, customerId } = await test.seed();
  const { id } = await createConversation(test.db, { subject: 'Order', mailboxId, customerId });
  return `/conversations/${id}`;
}
const messages = async (url: string) =>
  (await call(ann, 'GET', `${url}/messages`)).json().items as {
    bodyText: string;
    direction: string;
    attachments: { id: number; filename: string; size: number }[];
  }[];

it('takes files of any type, and gives back the same bytes once they are sent', async () => {
  const url = await ticket();
  const bytes = randomBytes(300_000);
  const picture = await uploaded(ann, '../été "1".png', bytes);
  expect(picture).toEqual({ id: picture.id, filename: 'été _1_.png', size: bytes.length });
  // Types that a server would otherwise read as something of its own.
  const json = await uploaded(ann, 'data.json', '{"not": "parsed"', 'application/json');
  const form = await uploaded(ann, 'page', 'x', 'multipart/form-data; boundary=x');
  const empty = await uploaded(ann, 'empty.txt', '', 'text/plain');

  const uploadIds = [picture.id, json.id, form.id, empty.id];
  expect((await call(ann, 'POST', `${url}/notes`, { text: 'See', uploadIds })).statusCode).toBe(
    201,
  );
  const [note] = await messages(url);
  expect(note!.attachments.map((a) => a.size)).toEqual([bytes.length, 16, 1, 0]);
  const file = await call(bob, 'GET', `/attachments/${note!.attachments[0]!.id}`);
  expect(file.rawPayload.equals(bytes)).toBe(true);
});

it('takes files only from whoever is signed in, and lets nobody else use them', async () => {
  const url = await ticket();
  expect((await upload({}, 'a.png', 'x')).status).toBe(401);
  const { id } = await uploaded(ann, 'a.png', 'x');
  const reply = { text: 'See', uploadIds: [id] };
  expect((await call(bob, 'POST', `${url}/replies`, reply)).statusCode).toBe(404);
  expect((await call(shop, 'POST', `${url}/replies`, reply)).statusCode).toBe(404);
  expect((await call(ann, 'POST', `${url}/replies`, reply)).statusCode).toBe(202);
  expect((await call(ann, 'POST', `${url}/replies`, reply)).statusCode).toBe(404);

  const own = await uploaded(shop, 'b.png', 'x');
  const sent = await call(shop, 'POST', `${url}/replies`, { text: 'See', uploadIds: [own.id] });
  expect(sent.statusCode).toBe(202);
});

it('refuses a file that is too large, whether or not that is said beforehand', async () => {
  const kept = async () => (await readdir(join(root, 'attachments')).catch(() => [])).length;
  const before = await kept();
  const large = new Uint8Array(MAX_FILE_BYTES + 1);
  const said = await upload(ann, 'large.bin', large);
  expect(said.status).toBe(413);
  expect(await said.json()).toEqual({ error: 'It is larger than 25 MB.' });
  const chunk = new Uint8Array(1024 * 1024);
  let left = 27;
  const unsaid = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (left-- > 0) controller.enqueue(chunk);
      else controller.close();
    },
  });
  expect((await upload(ann, 'large.bin', unsaid)).status).toBe(413);
  expect(await kept()).toBe(before);
  // The limit itself is fine.
  expect((await upload(ann, 'fits.bin', large.subarray(1))).status).toBe(201);
});

it('keeps nothing of an upload that breaks off', async () => {
  const files = async () => (await readdir(join(root, 'attachments'))).sort();
  await uploaded(ann, 'a.png', 'x');
  const before = await files();
  const socket = connect(port, '127.0.0.1');
  socket.write(
    `POST /uploads?filename=half.bin HTTP/1.1\r\nHost: x\r\nAuthorization: ${ann.authorization}\r\n` +
      `Content-Type: image/png\r\nContent-Length: 1000000\r\n\r\n${'x'.repeat(200_000)}`,
  );
  await vi.waitFor(async () => expect((await files()).length).toBe(before.length + 1), 5000);
  socket.destroy();
  await vi.waitFor(async () => expect(await files()).toEqual(before), 5000);
});

it('saves drafts for their writer only, and answers an outdated save with the latest', async () => {
  const url = await ticket();
  const file = await uploaded(ann, 'a.png', 'x');
  const version = randomUUID();
  const draft = {
    html: '<p>So far</p><script>x()</script>',
    recipients: { to: ['a@example.org'], cc: [], bcc: ['e@example.org'], typed: { to: 'b@' } },
    uploadIds: [file.id],
    base: null,
    version,
  };
  const saved = await call(ann, 'PUT', `${url}/drafts/reply`, draft);
  expect(saved.statusCode).toBe(200);
  expect(saved.json()).toMatchObject({
    version,
    kind: 'reply',
    html: '<p>So far</p>',
    recipients: { bcc: ['e@example.org'], typed: { to: 'b@', cc: '', bcc: '' } },
    files: [{ filename: 'a.png' }],
    leaveOutSignature: false,
  });
  expect((await call(ann, 'GET', `${url}/drafts`)).json().items).toEqual([saved.json()]);
  expect((await call(bob, 'GET', `${url}/drafts`)).json().items).toEqual([]);
  expect((await call(shop, 'GET', `${url}/drafts`)).statusCode).toBe(409);
  // Nobody can tell from the ticket, or from the file, that there is one.
  expect(JSON.stringify((await call(bob, 'GET', url)).json())).not.toContain('So far');

  const late = await call(ann, 'PUT', `${url}/drafts/reply`, { html: '<p>Old</p>', base: null });
  expect(late.statusCode).toBe(409);
  expect(late.json().draft).toEqual(saved.json());

  // Sending it removes it, and a second tab cannot send it again.
  const reply = { html: '<p>So far</p>', uploadIds: [file.id], draftVersion: version };
  expect((await call(ann, 'POST', `${url}/replies`, reply)).statusCode).toBe(202);
  expect((await call(ann, 'POST', `${url}/replies`, reply)).statusCode).toBe(409);
  expect((await call(ann, 'GET', `${url}/drafts`)).json().items).toEqual([]);
  expect(await messages(url)).toHaveLength(1);
});

it('keeps drafts of new messages, and sends or discards them', async () => {
  const { mailboxId } = await test.seed();
  const [id, other] = [randomUUID(), randomUUID()];
  const save = (which: string, body: object) => call(ann, 'PUT', `/drafts/${which}`, body);
  const first = (
    await save(id, { html: '<p>1</p>', subject: 'One', mailboxId, base: null })
  ).json();
  const second = (await save(other, { html: '<p>2</p>', base: null })).json() as Draft;
  const list = async (who = ann) => (await call(who, 'GET', '/drafts')).json().items as Draft[];
  expect((await list()).map((d) => d.id)).toEqual([other, id]);
  expect(await list(bob)).toEqual([]);

  const discard = (who: typeof ann, version: string) =>
    call(who, 'DELETE', `/drafts/${other}?version=${version}`);
  await discard(bob, second.version);
  expect((await discard(ann, randomUUID())).statusCode).toBe(409);
  expect(await list()).toHaveLength(2);
  expect((await discard(ann, second.version)).statusCode).toBe(204);

  const mail = { to: 'g@example.org', subject: 'One', html: '<p>1</p>', mailboxId };
  const sent = await call(ann, 'POST', '/conversations', { ...mail, draftVersion: first.version });
  expect(sent.statusCode).toBe(201);
  expect(await list()).toEqual([]);
});

it('lets everyone write their own signature, and leaves admin things to admins', async () => {
  const me = async (who = ann) => (await call(who, 'GET', '/me')).json().agent;
  expect(await me()).toMatchObject({ name: 'ann', role: 'agent', signature: null });
  const saved = await call(ann, 'PATCH', '/me', {
    signature: '<p><b>Ann</b></p><script>x()</script>',
  });
  expect(saved.json()).toEqual({ signature: '<p><b>Ann</b></p>' });
  expect((await me()).signature).toBe('<p><b>Ann</b></p>');
  expect((await me(bob)).signature).toBeNull();
  expect(JSON.stringify((await call(bob, 'GET', '/agents')).json())).not.toContain('signature');
  expect((await call(shop, 'PATCH', '/me', { signature: 'x' })).statusCode).toBe(409);
  expect((await call(ann, 'PATCH', '/me', { role: 'admin' })).statusCode).toBe(400);

  const url = await ticket();
  const send = (who: typeof ann, to: string, body: object) =>
    call(who, 'POST', `${url}/${to}`, body);
  await send(ann, 'replies', { text: 'Signed' });
  await send(ann, 'replies', { text: 'Bare', signature: false });
  await send(shop, 'replies', { text: 'Automatic' });
  await send(ann, 'notes', { text: 'Note' });
  // The signature does not count as something written.
  expect((await send(ann, 'replies', { html: '<p></p>' })).statusCode).toBe(400);
  expect((await messages(url)).map((m) => m.bodyText)).toEqual([
    'Signed\n\n-- \nAnn',
    'Bare',
    'Automatic',
    'Note',
  ]);

  const refused = await Promise.all([
    call(ann, 'POST', '/mailboxes', {
      type: 'resend',
      address: 'x@example.org',
      apiKey: 'k',
      start: 'fresh',
    }),
    call(ann, 'PATCH', '/mailboxes/1', { fromName: 'x' }),
    call(ann, 'GET', '/mailboxes/1/receiving'),
    call(ann, 'POST', '/agents', { email: 'x@example.org', name: 'x' }),
    call(ann, 'PATCH', '/agents/1', { role: 'admin' }),
    call(ann, 'POST', '/agents/1/password-reset'),
  ]);
  expect(refused.map((r) => r.statusCode)).toEqual(refused.map(() => 403));
});
