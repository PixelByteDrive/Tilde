import { createAgent, createApiKey, findMailbox, mailboxes } from '@tilde/db';
import { openCredentials, saveCredentials, spoolOf } from '@tilde/mailboxes';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage, type FileStorage } from '@tilde/storage';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { fakeService } from '../../../packages/transports/src/testing';
import { buildApp } from './app';

const secretKey = 'k'.repeat(32);
const publicUrl = 'https://help.example.org';
let test: TestDb;
let root: string;
let redis: Redis;
let storage: FileStorage;
let app: Awaited<ReturnType<typeof buildApp>>;
let providers: Awaited<ReturnType<typeof fakeService>>;
let session: Record<string, string>;
let agentKey: string;
/** Whose account the fake providers say signed in. */
let signedIn = 'support@example.com';

beforeAll(async () => {
  test = await createTestDb();
  root = await mkdtemp(join(tmpdir(), 'tilde-transports-'));
  storage = diskStorage(root);
  redis = new Redis(loadConfig().redisUrl, { keyPrefix: `${randomUUID()}:` });
  providers = await fakeService(({ url }) => {
    if (url.pathname === '/token') {
      return { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 };
    }
    if (url.pathname === '/me') return { mail: signedIn, userPrincipalName: signedIn };
    if (url.pathname.endsWith('/profile')) return { emailAddress: signedIn, historyId: '1' };
    // Folders and message lists, of either provider.
    return { value: [], messages: [] };
  });
  const endpoints = {
    authUrl: `${providers.url}/authorize`,
    tokenUrl: `${providers.url}/token`,
    apiUrl: providers.url,
  };
  app = await buildApp({
    db: test.db,
    storage,
    redis,
    secretKey,
    publicUrl,
    providers: { microsoft: endpoints, gmail: endpoints },
  });
  const password = 'correct horse battery';
  await createAgent(test.db, { email: 'ann@example.com', name: 'Ann', password, role: 'admin' });
  const bob = await createAgent(test.db, { email: 'bob@example.com', name: 'Bob', password });
  agentKey = (await createApiKey(test.db, { name: 'bob', agentId: bob.id })).key;
  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: 'ann@example.com', password },
  });
  session = { tilde_session: login.cookies[0]!.value };
});
afterAll(async () => {
  await app?.close();
  await providers?.close();
  redis?.disconnect();
  await test?.drop();
  await rm(root, { recursive: true, force: true });
});

describe('the Postmark webhook', () => {
  const raw = 'Message-ID: <a@example.org>\r\nSubject: Hi\r\n\r\nHello';
  let id: number;

  beforeAll(async () => {
    const config = { serverToken: 'token', webhookSecret: 'hook-secret' };
    const [mailbox] = await test.db
      .insert(mailboxes)
      .values({
        address: 'postmark@example.com',
        transportType: 'postmark',
        credentialsRef: await saveCredentials(storage, secretKey, config),
      })
      .returning();
    id = mailbox!.id;
  });

  const deliver = (password: string, payload: object) =>
    app.inject({
      method: 'POST',
      url: `/inbound/postmark/${id}`,
      headers: { authorization: `Basic ${Buffer.from(`postmark:${password}`).toString('base64')}` },
      payload,
    });
  const waiting = async () => {
    const spool = storage.spool(spoolOf(id));
    return Promise.all((await spool.list()).map(async (n) => (await spool.get(n)).toString()));
  };

  it('tells an admin, and only an admin, the URL to give Postmark', async () => {
    const url = `/mailboxes/${id}/webhook`;
    const shown = await app.inject({ url, cookies: session });
    expect(shown.json()).toEqual({
      url: `https://postmark:hook-secret@help.example.org/api/inbound/postmark/${id}`,
    });
    const agent = await app.inject({ url, headers: { authorization: `Bearer ${agentKey}` } });
    expect(agent.statusCode).toBe(403);
  });

  it('keeps nothing without the password', async () => {
    expect((await deliver('wrong', { RawEmail: raw })).statusCode).toBe(401);
    expect(await waiting()).toEqual([]);
  });

  it('asks to be sent mail again when the raw email is missing', async () => {
    const answer = await deliver('hook-secret', { TextBody: 'Hello' });
    expect(answer.statusCode).toBe(422);
    expect(answer.json().error).toContain('Include raw email content');
  });

  it('puts the raw email where the worker reads it', async () => {
    expect((await deliver('hook-secret', { RawEmail: raw })).statusCode).toBe(200);
    expect(await waiting()).toEqual([raw]);
  });
});

describe.each(['microsoft', 'gmail'] as const)('signing in to %s', (type) => {
  const address = `${type}@example.com`;
  const start = (cookies = session) =>
    app.inject({
      method: 'POST',
      url: '/mailboxes/sign-in',
      cookies,
      payload: { type, address, clientId: 'client', clientSecret: 'very-secret' },
    });
  async function begin() {
    const response = await start();
    const url = new URL(response.json().url);
    return { url, state: url.searchParams.get('state')!, cookie: response.cookies[0]! };
  }
  const finish = (state: string, cookie: string) =>
    app.inject({
      url: `/oauth/${type}/callback?code=abc&state=${state}`,
      cookies: { tilde_oauth: cookie },
    });
  const settings = (outcome: string) => `${publicUrl}/#settings/integrations/${outcome}`;

  it('connects the mailbox of whoever signs in', async () => {
    signedIn = address;
    const { url, state, cookie } = await begin();
    expect(url.searchParams.get('redirect_uri')).toBe(`${publicUrl}/api/oauth/${type}/callback`);
    expect(url.href).not.toContain('very-secret');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax' });

    const answer = await finish(state, cookie.value);
    expect(answer.headers.location).toBe(settings('connected'));
    const mailbox = (await findMailbox(test.db, address))!;
    expect(mailbox.transportType).toBe(type);
    expect(await openCredentials(mailbox, storage, secretKey)).toMatchObject({
      clientSecret: 'very-secret',
      refreshToken: 'refresh',
    });

    // The same answer does not work twice.
    expect((await finish(state, cookie.value)).headers.location).toBe(settings('problem-expired'));
  });

  it('gives a connected mailbox a new sign-in and leaves its place', async () => {
    signedIn = address;
    const before = (await findMailbox(test.db, address))!;
    const { state, cookie } = await begin();
    expect((await finish(state, cookie.value)).headers.location).toBe(settings('connected'));
    const after = (await findMailbox(test.db, address))!;
    expect(after.id).toBe(before.id);
    expect(after.syncCursor).toBe(before.syncCursor);
    expect(after.credentialsRef).not.toBe(before.credentialsRef);
  });

  it('refuses an answer in a browser that did not start it', async () => {
    const { state } = await begin();
    const answer = await finish(state, 'someone-else');
    expect(answer.headers.location).toBe(settings('problem-expired'));
  });

  it('is for admins', async () => {
    expect((await start({})).statusCode).toBe(401);
  });
});

it('notices someone signing in to Gmail as somebody else', async () => {
  signedIn = 'private@example.com';
  const response = await app.inject({
    method: 'POST',
    url: '/mailboxes/sign-in',
    cookies: session,
    payload: { type: 'gmail', address: 'team@example.com', clientId: 'c', clientSecret: 's' },
  });
  const state = new URL(response.json().url).searchParams.get('state')!;
  const answer = await app.inject({
    url: `/oauth/gmail/callback?code=abc&state=${state}`,
    cookies: { tilde_oauth: state },
  });
  expect(answer.headers.location).toContain('problem-account');
  expect(await findMailbox(test.db, 'team@example.com')).toBeNull();
});
