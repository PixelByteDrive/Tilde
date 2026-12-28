import {
  addMessage,
  attachments,
  createAgent,
  createApiKey,
  createConversation,
  messages,
} from '@tilde/db';
import type { BulkResult, Forward } from '@tilde/shared';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage } from '@tilde/storage';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { buildApp } from './app';

let test: TestDb;
let root: string;
let redis: Redis;
let app: Awaited<ReturnType<typeof buildApp>>;
let ann: Record<string, string>;
let bob: Record<string, string>;
let shop: Record<string, string>;
let storage: ReturnType<typeof diskStorage>;

beforeAll(async () => {
  test = await createTestDb();
  root = await mkdtemp(join(tmpdir(), 'tilde-bulk-'));
  storage = diskStorage(root);
  // Ids repeat between test databases, so rate limits are counted apart from other tests'.
  redis = new Redis(loadConfig().redisUrl, { keyPrefix: `${randomUUID()}:` });
  app = await buildApp({
    db: test.db,
    storage,
    redis,
    secretKey: 'k'.repeat(32),
    publicUrl: 'https://help.example.org',
  });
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

const post = (headers: Record<string, string>, url: string, payload: object = {}) =>
  app.inject({ method: 'POST', url, headers, payload });
const get = async (headers: Record<string, string>, url: string) =>
  (await app.inject({ url, headers })).json();

async function ticket() {
  const { mailboxId, customerId } = await test.seed();
  const { id } = await createConversation(test.db, { subject: 'Order', mailboxId, customerId });
  const message = await addMessage(test.db, id, {
    direction: 'inbound',
    authorCustomerId: customerId,
    bodyText: 'Where is it?',
  });
  return { id, messageId: message.id };
}

it('changes several tickets in one request, and undoes it', async () => {
  const [one, two] = [(await ticket()).id, (await ticket()).id];
  await post(ann, `/conversations/${two}/actions`, {
    actions: [{ type: 'set_status', status: 'spam' }],
  });
  const answer = await post(ann, '/conversations/bulk', {
    ids: [one, two],
    actions: [{ type: 'set_status', status: 'closed' }],
  });
  expect(answer.statusCode).toBe(200);
  const { results } = answer.json() as { results: BulkResult[] };
  expect(results).toMatchObject([
    { id: one, ok: true, undo: { id: one } },
    { id: two, ok: false, error: 'Cannot resolve a ticket in spam' },
  ]);
  const undone = await post(ann, '/conversations/bulk/undo', { changes: [results[0]!.undo] });
  expect(undone.json()).toEqual({ results: [{ id: one, ok: true }] });
  expect((await get(ann, `/conversations/${one}`)).status).toBe('open');
});

it('refuses what does not belong in bulk, and more than 200 at a time', async () => {
  const { id } = await ticket();
  const bulk = (body: object, who = ann) => post(who, '/conversations/bulk', body);
  const refused = [
    { ids: [id], actions: [{ type: 'reply', text: 'Hi' }] },
    { ids: [id], actions: [{ type: 'merge', targetId: 1 }] },
    { ids: [id], actions: [{ type: 'set_status', status: 'gone' }] },
    { ids: [], read: true },
    { ids: [id] },
    { ids: Array.from({ length: 201 }, (_, n) => n + 1), read: true },
  ];
  for (const body of refused) {
    expect((await bulk(body)).statusCode, JSON.stringify(body).slice(0, 80)).toBe(400);
  }
  expect((await bulk({ ids: [id], read: false }, shop)).statusCode).toBe(409);
  expect((await post({}, '/conversations/bulk', { ids: [id], read: true })).statusCode).toBe(401);
});

it('marks tickets unread for whoever asks alone', async () => {
  const { id, messageId } = await ticket();
  const unread = async (who: typeof ann) =>
    ((await get(who, '/conversations?limit=200')).items as { id: number; unread: boolean }[]).find(
      (card) => card.id === id,
    )!.unread;
  for (const who of [ann, bob]) await post(who, `/conversations/${id}/read`, { messageId });
  expect((await post(ann, `/conversations/${id}/unread`)).statusCode).toBe(204);
  expect([await unread(ann), await unread(bob)]).toEqual([true, false]);
  await post(ann, '/conversations/bulk', { ids: [id], read: true });
  expect(await unread(ann)).toBe(false);
});

it('lists spam and trash as views of their own', async () => {
  const { id } = await ticket();
  await post(ann, '/conversations/bulk', {
    ids: [id],
    actions: [{ type: 'set_status', status: 'trash' }],
  });
  expect((await get(ann, '/conversations?view=Trash')).items).toMatchObject([{ id }]);
  const names = (await get(ann, '/views')).items.map((view: { name: string }) => view.name);
  expect(names.slice(-2)).toEqual(['Spam', 'Trash']);
});

it('answers what there is to tell someone, and only to people', async () => {
  const { unread, cursor, items } = await get(ann, '/notifications');
  expect(unread).toBeGreaterThan(0);
  expect(items).toEqual([]);
  expect(await get(ann, `/notifications?after=${cursor}`)).toMatchObject({ items: [] });
  expect((await app.inject({ url: '/notifications', headers: shop })).statusCode).toBe(409);
});

it('forwards a file without storing it again, and links the tickets', async () => {
  const { id, messageId } = await ticket();
  const storageKey = await storage.put('attachments', Buffer.from('the photo'));
  const photo = { filename: 'photo.png', contentType: 'image/png', size: 9, storageKey };
  await test.db.insert(attachments).values({ ...photo, messageId });
  const zone = { messageId, timeZone: 'Mars/Olympus' };
  expect((await post(ann, `/conversations/${id}/forward`, zone)).statusCode).toBe(400);
  expect((await post(ann, '/conversations/999999/forward')).statusCode).toBe(404);

  const made = await post(ann, `/conversations/${id}/forward`, { messageId });
  expect(made.statusCode).toBe(201);
  const { subject, html, files, mailboxId } = made.json() as Forward;
  const mail = {
    to: 'maker@example.net',
    subject,
    html: `<p>Yours?</p>${html}`,
    mailboxId,
    uploadIds: files.map((file) => file.id),
    forwardOf: id,
  };
  // Nobody else can use what was prepared for her.
  expect((await post(bob, '/conversations', mail)).statusCode).toBe(404);
  const sent = await post(ann, '/conversations', mail);
  expect(sent.statusCode).toBe(201);
  const created = sent.json().id as number;

  const [forwarded] = (await get(bob, `/conversations/${created}/messages`)).items;
  const [file] = forwarded.attachments;
  expect(file).toMatchObject({ filename: 'photo.png' });
  const download = await app.inject({ url: `/attachments/${file.id}`, headers: bob });
  expect(download.rawPayload.toString()).toBe('the photo');
  expect(await readdir(join(root, 'attachments'))).toHaveLength(1);

  const [note] = await test.db.select().from(messages).where(eq(messages.direction, 'note'));
  expect(note!.conversationId).toBe(id);
  expect(note!.bodyHtmlSanitized).toContain(`https://help.example.org/#${created}`);
});
