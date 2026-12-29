import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { transportContract } from './contract';
import { gmailTransport, type GmailConfig } from './gmail';
import { fakeService, forward, nextTime, rawMail, received } from './testing';

interface Item {
  id: string;
  at: number;
  raw: string;
}
interface Account {
  /** In the order they came, which is also their history. */
  inbox: Item[];
  forgotten: boolean;
}

const accounts = new Map<string, Account>();
let api: Awaited<ReturnType<typeof fakeService>>;

beforeAll(async () => {
  api = await fakeService(async ({ url, headers, body }, response) => {
    if (url.pathname === '/token') {
      const token = new URLSearchParams(body.toString()).get('refresh_token')!;
      return { access_token: token, expires_in: 3600 };
    }
    const account = accounts.get(headers.authorization!.slice('Bearer '.length));
    if (!account) {
      response.statusCode = 401;
      return {};
    }
    if (url.pathname === '/upload/gmail/v1/users/me/messages/send') {
      await forward(body);
      return { id: 'sent' };
    }
    const path = url.pathname.replace('/gmail/v1/users/me', '');
    const label = url.searchParams.get('labelIds') ?? url.searchParams.get('labelId');
    const inbox = label === 'SENT' ? [] : account.inbox;
    if (path === '/profile') return { historyId: String(account.inbox.length) };
    if (path === '/messages') {
      const after = Number(/after:(-?\d+)/.exec(url.searchParams.get('q') ?? '')?.[1] ?? -1);
      const matching = inbox.filter((m) => m.at / 1000 > after).reverse();
      const from = Number(url.searchParams.get('pageToken') ?? 0);
      // Two to a page at most.
      const size = Math.min(2, Number(url.searchParams.get('maxResults')));
      return {
        messages: matching.slice(from, from + size).map(({ id }) => ({ id })),
        ...(from + size < matching.length && { nextPageToken: String(from + size) }),
      };
    }
    if (path === '/history') {
      if (account.forgotten) return undefined;
      const added = inbox.slice(Number(url.searchParams.get('startHistoryId')));
      return {
        historyId: String(account.inbox.length),
        history: added.map(({ id }) => ({
          messagesAdded: [{ message: { id, labelIds: ['INBOX'] } }],
        })),
      };
    }
    const found = account.inbox.find((m) => path === `/messages/${m.id}`);
    if (!found) return undefined;
    const format = url.searchParams.get('format');
    return {
      id: found.id,
      internalDate: String(found.at),
      sizeEstimate: found.raw.length,
      ...(format === 'raw' && { raw: Buffer.from(found.raw).toString('base64url') }),
      ...(format === 'metadata' && {
        payload: { headers: [{ name: 'Subject', value: 'Question' }] },
      }),
    };
  });
});
afterAll(() => api.close());

function harness(overrides: Partial<GmailConfig> = {}) {
  const refreshToken = randomUUID();
  const account: Account = { inbox: [], forgotten: false };
  accounts.set(refreshToken, account);
  const transport = gmailTransport({
    clientId: 'client',
    clientSecret: 'secret',
    refreshToken,
    apiUrl: api.url,
    tokenUrl: `${api.url}/token`,
    ...overrides,
  });
  const deliver = async (messageId: string, text?: string) => {
    const raw = rawMail('support@example.com', messageId, text);
    account.inbox.push({ id: randomUUID(), at: nextTime(), raw });
  };
  return { transport, deliver, account };
}

transportContract('gmail', () => ({ ...harness(), received }));

describe('gmail', () => {
  it('reads a long history oldest first', async () => {
    const { transport, deliver } = harness({ batchSize: 2 });
    for (let n = 0; n < 5; n++) await deliver(`<${n}@example.org>`);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (;;) {
      const { messages, nextCursor } = await transport.fetchSince(cursor);
      if (messages.length === 0) break;
      seen.push(...messages.map((m) => /<(\d)@/.exec(m.raw.toString())![1]!));
      cursor = nextCursor;
    }
    expect(seen).toEqual([...'01234']);
  });

  it('carries on by time when Gmail has forgotten the history', async () => {
    const { transport, deliver, account } = harness();
    await deliver('<before@example.org>');
    let cursor = await transport.latestCursor();
    await deliver('<after@example.org>');
    account.forgotten = true;
    const raw: string[] = [];
    for (let n = 0; n < 3; n++) {
      const result = await transport.fetchSince(cursor);
      raw.push(...result.messages.map((m) => m.raw.toString()));
      cursor = result.nextCursor;
    }
    // The newest one already read may come again, which Message-ID takes care of.
    expect(raw.join()).toContain('<after@example.org>');
  });

  it('returns only the headers of an oversized message', async () => {
    const { transport, deliver } = harness({ maxMessageBytes: 100 });
    await deliver('<big@example.org>', 'x'.repeat(500));
    const [message] = (await transport.fetchSince(null)).messages;
    expect(message!.oversized).toBe(true);
    expect(message!.raw.toString()).toContain('Subject: Question');
  });
});
