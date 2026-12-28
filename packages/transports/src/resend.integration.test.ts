import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { transportContract } from './contract';
import { resendReceiving, resendTransport, type ResendConfig } from './resend';

// A stand-in for the receiving API. Mail leaves over SMTP to Mailpit.
interface Email {
  id: string;
  to: string[];
  created_at: string;
  raw: string;
}

/** Newest first, as Resend lists them. */
const account: Email[] = [];
const bounces = {
  record: 'SPF',
  type: 'MX',
  name: 'send',
  value: 'bounce.test',
  status: 'verified',
};
const receiving = (status: string) => ({
  record: 'Receiving',
  type: 'MX',
  name: 'help',
  value: 'receive.test',
  priority: 10,
  status,
});
const domains = [
  { id: 'a', name: 'off.test', capabilities: { receiving: 'disabled' }, records: [bounces] },
  {
    id: 'b',
    name: 'waiting.test',
    capabilities: { receiving: 'enabled' },
    records: [bounces, receiving('pending')],
  },
  {
    id: 'c',
    name: 'ready.test',
    capabilities: { receiving: 'enabled' },
    records: [bounces, receiving('verified')],
  },
];
let server: Server;
let url: string;
let clock = Date.parse('2026-12-01T00:00:00Z');

beforeAll(async () => {
  server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url!, url);
    const json = (body: unknown) => response.end(JSON.stringify(body));
    const [, id] = /^\/raw\/(.+)$/.exec(pathname) ?? [];
    if (id) return response.end(account.find((e) => e.id === id)!.raw);
    if (request.headers.authorization !== 'Bearer re_test') {
      response.statusCode = 401;
      return json({});
    }
    if (pathname === '/domains') {
      // One to a page, so finding a later one takes following the pages.
      const at = searchParams.has('after')
        ? domains.findIndex((d) => d.id === searchParams.get('after')) + 1
        : 0;
      return json({ data: domains.slice(at, at + 1), has_more: at + 1 < domains.length });
    }
    const domain = domains.find((d) => pathname === `/domains/${d.id}`);
    if (domain) return json(domain);
    if (pathname === '/emails/receiving') {
      const after = searchParams.get('after');
      const from = after ? account.findIndex((e) => e.id === after) + 1 : 0;
      const limit = Number(searchParams.get('limit'));
      const data = account.slice(from, from + limit).map(({ id, to, created_at }) => ({
        id,
        to,
        created_at,
      }));
      return json({ data, has_more: from + limit < account.length });
    }
    const email = account.find((e) => pathname === `/emails/receiving/${e.id}`);
    if (!email) response.statusCode = 404;
    return json(email && { raw: { download_url: `${url}/raw/${email.id}` } });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

function arrive(to: string, messageId: string, text = 'Help!') {
  const id = randomUUID();
  const raw = `Message-ID: ${messageId}\r\nTo: ${to}\r\nSubject: Question\r\n\r\n${text}`;
  account.unshift({ id, to: [to], created_at: new Date((clock += 1000)).toISOString(), raw });
}

function harness(overrides: Partial<ResendConfig> = {}) {
  const address = `${randomUUID()}@example.com`;
  const transport = resendTransport({
    apiKey: 're_test',
    address,
    apiUrl: url,
    smtp: { host: '127.0.0.1', port: 1026, security: 'none' },
    ...overrides,
  });
  const deliver = async (messageId: string, text?: string) => arrive(address, messageId, text);
  return { transport, deliver };
}

async function mailpit(path: string) {
  const response = await fetch(`http://127.0.0.1:8026/api/v1/${path}`);
  if (!response.ok) throw new Error(`Mailpit: HTTP ${response.status}`);
  return response;
}

transportContract('resend', () => ({
  ...harness(),
  received: (message) =>
    vi.waitFor(async () => {
      const query = encodeURIComponent(`subject:"${message.subject}"`);
      const found = (await (await mailpit(`search?query=${query}`)).json()) as {
        messages: { ID: string }[];
      };
      expect(found.messages).toHaveLength(1);
      return (await mailpit(`message/${found.messages[0]!.ID}/raw`)).text();
    }),
}));

describe('resend', () => {
  it('works through a backlog longer than one page, leaving other addresses alone', async () => {
    const { transport, deliver } = harness({ batchSize: 100 });
    for (let n = 0; n < 120; n++) {
      await deliver(`<backlog-${n}@example.org>`);
      if (n % 10 === 0) arrive('someone-else@example.com', `<other-${n}@example.org>`);
    }

    const first = await transport.fetchSince(null);
    const second = await transport.fetchSince(first.nextCursor);
    expect(first.messages).toHaveLength(100);
    expect(second.messages).toHaveLength(20);
    expect(first.messages[0]!.raw.toString()).toContain('<backlog-0@');
    expect(second.messages.at(-1)!.raw.toString()).toContain('<backlog-119@');
  });

  it('returns only the headers of an oversized message', async () => {
    const { transport, deliver } = harness({ maxMessageBytes: 2000 });
    await deliver('<big@example.org>', 'x'.repeat(5000));

    const [message] = (await transport.fetchSince(null)).messages;
    expect(message!.oversized).toBe(true);
    expect(message!.raw.toString()).toContain('<big@example.org>');
    expect(message!.raw.length).toBeLessThan(2000);
  });

  it('has no Sent folder', async () => {
    const { transport, deliver } = harness();
    await deliver('<inbox-only@example.org>');
    await expect(transport.fetchSince(null, { folder: 'sent' })).resolves.toMatchObject({
      messages: [],
    });
  });

  it('refuses a bad key without repeating it', async () => {
    const { transport } = harness({ apiKey: 're_wrong' });
    await expect(transport.verify()).rejects.toThrow(
      'Resend refused the API key. It needs full access.',
    );
  });
});

it.each([
  ['off.test', { state: 'disabled', record: null }],
  ['nowhere.test', { state: 'missing', record: null }],
  ['waiting.test', { state: 'waiting', record: { name: 'help', value: 'receive.test' } }],
  ['Ready.test', { state: 'ready' }],
])('says whether %s can receive', async (domain, expected) => {
  const config = { apiKey: 're_test', address: `support@${domain}`, apiUrl: url };
  expect(await resendReceiving(config)).toMatchObject(expected);
});
