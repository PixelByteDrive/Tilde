import { diskStorage } from '@tilde/storage';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { transportContract } from './contract';
import { postmarkTransport, type PostmarkConfig } from './postmark';
import { fakeService, rawMail, received } from './testing';

let api: Awaited<ReturnType<typeof fakeService>>;
let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'tilde-postmark-'));
  api = await fakeService(({ url, headers }, response) => {
    if (headers['x-postmark-server-token'] !== 'token') response.statusCode = 401;
    return url.pathname === '/server' ? {} : undefined;
  });
});
afterAll(async () => {
  await api.close();
  await rm(root, { recursive: true, force: true });
});

function harness(overrides: Partial<PostmarkConfig> = {}) {
  const spool = diskStorage(root).spool(randomUUID());
  const transport = postmarkTransport(
    {
      serverToken: 'token',
      webhookSecret: 'secret',
      apiUrl: api.url,
      smtp: { host: '127.0.0.1', port: 1026, security: 'none' },
      ...overrides,
    },
    spool,
  );
  // What the webhook does with arriving mail.
  const deliver = (messageId: string, text?: string) =>
    spool.add(Buffer.from(rawMail('support@example.com', messageId, text)));
  return { transport, deliver, spool };
}

transportContract('postmark', () => ({ ...harness(), received }));

describe('postmark', () => {
  it('keeps the order of mail added at once', async () => {
    const { transport, deliver } = harness();
    await Promise.all([0, 1, 2, 3, 4].map((n) => deliver(`<${n}@example.org>`)));
    const { messages } = await transport.fetchSince(null);
    expect(messages.map((m) => /<(\d)@/.exec(m.raw.toString())![1])).toEqual([...'01234']);
  });

  it('returns only the headers of an oversized message', async () => {
    const { transport, deliver } = harness({ maxMessageBytes: 200 });
    await deliver('<big@example.org>', 'x'.repeat(500));
    const [message] = (await transport.fetchSince(null)).messages;
    expect(message!.oversized).toBe(true);
    expect(message!.raw.length).toBeLessThan(200);
  });

  it('refuses a bad token', async () => {
    const { transport } = harness({ serverToken: 'wrong' });
    await expect(transport.verify()).rejects.toThrow('Postmark refused the token.');
  });
});
