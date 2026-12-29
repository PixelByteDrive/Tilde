import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { transportContract } from './contract';
import { mailgunTransport, type MailgunConfig } from './mailgun';
import { fakeService, forward, rawMail, received } from './testing';

interface Stored {
  key: string;
  timestamp: number;
  recipient: string;
  raw: string;
}

const stored: Stored[] = [];
let api: Awaited<ReturnType<typeof fakeService>>;

beforeAll(async () => {
  api = await fakeService(async ({ method, url, headers, body }, response) => {
    if (headers.authorization !== `Basic ${Buffer.from('api:key').toString('base64')}`) {
      response.statusCode = 401;
      return {};
    }
    if (method === 'POST' && url.pathname === '/v3/mg.test/messages.mime') {
      const form = await new Response(new Uint8Array(body), {
        headers: { 'content-type': headers['content-type']! },
      }).formData();
      const mime = Buffer.from(await (form.get('message') as File).arrayBuffer());
      await forward(mime, String(form.get('to')).split(','));
      return { id: '<sent@mg.test>' };
    }
    if (url.pathname === '/v3/mg.test/events') {
      const begin = Number(url.searchParams.get('begin'));
      const from = Number(url.searchParams.get('page') ?? 0);
      const matching = stored.filter((s) => s.timestamp >= begin);
      // Two to a page, so that following pages is needed.
      const items = matching.slice(from, from + 2).map((s) => ({
        timestamp: s.timestamp,
        message: { recipients: [s.recipient] },
        storage: { key: s.key, url: `${api.url}/store/${s.key}` },
      }));
      const next = new URL(url);
      next.searchParams.set('page', String(from + 2));
      return { items, paging: { next: next.href } };
    }
    const found = stored.find((s) => url.pathname === `/store/${s.key}`);
    return found && headers.accept === 'message/rfc2822' ? { 'body-mime': found.raw } : undefined;
  });
});
afterAll(() => api.close());

let clock = Math.floor(Date.now() / 1000) - 3600;

function harness(overrides: Partial<MailgunConfig> = {}) {
  const address = `${randomUUID()}@mg.test`;
  const transport = mailgunTransport({
    apiKey: 'key',
    domain: 'mg.test',
    region: 'us',
    address,
    apiUrl: api.url,
    ...overrides,
  });
  const arrive = (messageId: string, timestamp = ++clock, recipient = address) =>
    stored.push({ key: randomUUID(), timestamp, recipient, raw: rawMail(recipient, messageId) });
  const deliver = async (messageId: string) => void arrive(messageId);
  return { transport, deliver, arrive };
}

transportContract('mailgun', () => ({ ...harness(), received }));

describe('mailgun', () => {
  it('finds mail listed after later mail, and leaves other addresses alone', async () => {
    const { transport, arrive } = harness();
    const later = clock + 100;
    arrive('<later@example.org>', later);
    arrive('<other@example.org>', later, 'someone@mg.test');
    const first = await transport.fetchSince(null);
    expect(first.messages).toHaveLength(1);
    arrive('<earlier@example.org>', later - 60);
    const second = await transport.fetchSince(first.nextCursor);
    expect(second.messages.map((m) => m.raw.toString())).toEqual([
      expect.stringContaining('<earlier@example.org>'),
    ]);
    await expect(transport.fetchSince(second.nextCursor)).resolves.toMatchObject({ messages: [] });
  });

  it('refuses a bad key', async () => {
    const { transport } = harness({ apiKey: 'wrong' });
    await expect(transport.verify()).rejects.toThrow('Mailgun refused');
  });
});
