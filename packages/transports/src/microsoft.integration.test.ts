import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { transportContract } from './contract';
import { microsoftTransport, type MicrosoftConfig } from './microsoft';
import { fakeService, forward, nextTime, rawMail, received } from './testing';

interface Item {
  id: string;
  receivedDateTime: string;
  raw: string;
}
interface Account {
  inbox: Item[];
  drafts: Map<string, { mime: Buffer; files: { name: string; content: Buffer }[] }>;
}

/** By refresh token, which the access token repeats. */
const accounts = new Map<string, Account>();
let api: Awaited<ReturnType<typeof fakeService>>;
let links = 0;

const seconds = (time: number) => new Date(time).toISOString().replace('.000Z', 'Z');

beforeAll(async () => {
  api = await fakeService(async ({ method, url, headers, body }, response) => {
    if (url.pathname === '/token') {
      const grant = new URLSearchParams(body.toString());
      const token = grant.get('refresh_token')!;
      if (!accounts.has(token)) {
        response.statusCode = 400;
        return { error: 'invalid_grant' };
      }
      return { access_token: token, expires_in: 3600, refresh_token: `${token}` };
    }
    const upload = /^\/up\/([^/]+)\/([^/]+)$/.exec(url.pathname);
    if (upload && method === 'PUT') {
      const file = accounts.get(upload[1]!)!.drafts.get(upload[2]!)!.files.at(-1)!;
      body.copy(file.content, Number(/bytes (\d+)-/.exec(String(headers['content-range']))![1]));
      return {};
    }
    const account = accounts.get(headers.authorization!.slice('Bearer '.length))!;
    const path = url.pathname.replace(/^\/me/, '');
    if (path === '/mailFolders/inbox') return {};
    if (path === '/sendMail') {
      await forward(Buffer.from(body.toString(), 'base64'));
      response.statusCode = 202;
      return '';
    }
    const folder = /^\/mailFolders\/(\w+)\/messages(\/delta)?$/.exec(path);
    if (folder) {
      const all = folder[1] === 'inbox' ? account.inbox : [];
      const filter = url.searchParams.get('$filter') ?? '';
      const ge = /ge (\S+)/.exec(filter)?.[1] ?? '1970-01-01';
      const le = /le (\S+)/.exec(filter)?.[1];
      const matching = all
        .filter((m) => Date.parse(m.receivedDateTime) >= Date.parse(ge))
        .filter((m) => !le || Date.parse(m.receivedDateTime) <= Date.parse(le));
      const item = ({ id, receivedDateTime }: Item) => ({ id, receivedDateTime });
      if (folder[2]) {
        // A link remembers how far it got, and every answer has a new one.
        const from = Number(url.searchParams.get('seen') ?? 0);
        const next = new URL(url);
        next.searchParams.set('seen', String(all.length));
        next.searchParams.set('link', String(++links));
        const value = all
          .slice(from)
          .filter((m) => matching.includes(m))
          .map(item);
        return { value, '@odata.deltaLink': next.href };
      }
      if (url.searchParams.get('$orderby')!.endsWith('desc')) matching.reverse();
      return { value: matching.slice(0, Number(url.searchParams.get('$top'))).map(item) };
    }
    const message = /^\/messages\/([^/]+)\/\$value$/.exec(path);
    if (message) return account.inbox.find((m) => m.id === message[1])?.raw;
    if (path === '/messages') {
      const id = randomUUID();
      account.drafts.set(id, { mime: Buffer.from(body.toString(), 'base64'), files: [] });
      return { id };
    }
    const [, draft, rest = ''] = /^\/(?:messages|upload)\/([^/]+)(\/.*)?$/.exec(path) ?? [];
    const found = account?.drafts.get(draft ?? '');
    if (rest === '/attachments') {
      const { name, contentBytes } = JSON.parse(body.toString());
      found!.files.push({ name, content: Buffer.from(contentBytes, 'base64') });
      return {};
    }
    if (rest === '/attachments/createUploadSession') {
      const { name, size } = JSON.parse(body.toString()).AttachmentItem;
      found!.files.push({ name, content: Buffer.alloc(size) });
      return { uploadUrl: `${api.url}/up/${headers.authorization!.slice(7)}/${draft}` };
    }
    if (rest === '/send') {
      sent.push(found!);
      account.drafts.delete(draft!);
      return '';
    }
    return undefined;
  });
});
afterAll(() => api.close());

const sent: { mime: Buffer; files: { name: string; content: Buffer }[] }[] = [];

function harness(overrides: Partial<MicrosoftConfig> = {}) {
  const refreshToken = randomUUID();
  const account: Account = { inbox: [], drafts: new Map() };
  accounts.set(refreshToken, account);
  const transport = microsoftTransport({
    clientId: 'client',
    clientSecret: 'secret',
    refreshToken,
    address: 'support@example.com',
    apiUrl: api.url,
    tokenUrl: `${api.url}/token`,
    ...overrides,
  });
  const deliver = async (messageId: string) => {
    const receivedDateTime = seconds(Math.floor(nextTime() / 1000) * 1000);
    const raw = rawMail('support@example.com', messageId);
    account.inbox.push({ id: randomUUID(), receivedDateTime, raw });
  };
  return { transport, deliver, account };
}

transportContract('microsoft', () => ({ ...harness(), received }));

describe('microsoft', () => {
  it('follows new mail with a delta query, and stays put when there is none', async () => {
    const { transport, deliver } = harness();
    await deliver('<old@example.org>');
    let cursor = await transport.latestCursor();
    const step = async () => {
      const result = await transport.fetchSince(cursor);
      cursor = result.nextCursor;
      return result.messages.length;
    };
    expect(await step()).toBe(0);
    const settled = cursor;
    expect(await step()).toBe(0);
    expect(cursor).toBe(settled);
    await deliver('<new@example.org>');
    expect(await step()).toBe(1);
  });

  it('builds mail too large for one request as a draft, then sends it', async () => {
    const { transport, account } = harness();
    const large = Buffer.alloc(7 * 1024 * 1024, 7);
    const small = Buffer.from('small');
    await transport.send({
      from: { address: 'support@example.com' },
      to: ['ada@example.org'],
      subject: 'Large',
      text: 'Attached',
      messageId: '<large@example.org>',
      attachments: [
        { filename: 'large.bin', contentType: 'application/x-test', content: large },
        { filename: 'small.txt', contentType: 'text/plain', content: small },
      ],
    });
    const [message] = sent;
    expect(message!.mime.toString()).toContain('Message-ID: <large@example.org>');
    expect(message!.mime.length).toBeLessThan(10_000);
    expect(message!.files.map((f) => f.name)).toEqual(['large.bin', 'small.txt']);
    expect(message!.files[0]!.content.equals(large)).toBe(true);
    expect(account.drafts.size).toBe(0);
  });

  it('keeps a new sign-in token', async () => {
    const { account } = harness();
    accounts.set('first', account);
    const keep = vi.fn(async () => {});
    const transport = microsoftTransport(
      {
        clientId: 'client',
        clientSecret: 'secret',
        refreshToken: 'first',
        address: 'support@example.com',
        apiUrl: api.url,
        tokenUrl: `${api.url}/token`,
      },
      keep,
    );
    await transport.verify();
    expect(keep).not.toHaveBeenCalled();
  });

  it('says to sign in again when the sign-in has ended', async () => {
    const { transport } = harness({ refreshToken: 'ended' });
    await expect(transport.verify()).rejects.toThrow('The sign-in is no longer valid.');
  });
});
