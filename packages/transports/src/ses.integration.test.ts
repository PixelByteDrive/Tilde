import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { transportContract } from './contract';
import { sesTransport, type SesConfig } from './ses';
import { fakeService, forward, nextTime, rawMail, received } from './testing';

const bucket = new Map<string, { at: number; raw: string }>();
let api: Awaited<ReturnType<typeof fakeService>>;

beforeAll(async () => {
  api = await fakeService(async ({ url, headers, body }, response) => {
    if (!headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=AKID/')) {
      response.statusCode = 403;
      return '';
    }
    if (url.pathname === '/v2/email/account') return {};
    if (url.pathname === '/v2/email/outbound-emails') {
      const { Content, Destination } = JSON.parse(body.toString()) as {
        Content: { Raw: { Data: string } };
        Destination: Record<string, string[] | undefined>;
      };
      const to = Object.values(Destination).flatMap((list) => list ?? []);
      await forward(Buffer.from(Content.Raw.Data, 'base64'), to);
      return { MessageId: 'sent' };
    }
    if (url.pathname === '/inbound') {
      const prefix = url.searchParams.get('prefix') ?? '';
      const keys = [...bucket.keys()].filter((key) => key.startsWith(prefix)).sort();
      // Two to a page.
      const from = Number(url.searchParams.get('continuation-token') ?? 0);
      const contents = keys.slice(from, from + 2).map((key) => {
        const modified = new Date(bucket.get(key)!.at).toISOString();
        return `<Contents><Key>${key.replace(/&/g, '&amp;')}</Key><LastModified>${modified}</LastModified></Contents>`;
      });
      const more = from + 2 < keys.length;
      return `<ListBucketResult><IsTruncated>${more}</IsTruncated>${contents.join('')}${
        more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ''
      }</ListBucketResult>`;
    }
    return bucket.get(decodeURIComponent(url.pathname.slice('/inbound/'.length)))?.raw;
  });
});
afterAll(() => api.close());

function harness(overrides: Partial<SesConfig> = {}) {
  const prefix = `${randomUUID()}/`;
  const transport = sesTransport({
    accessKeyId: 'AKID',
    secretAccessKey: 'secret',
    region: 'eu-west-1',
    bucket: 'inbound',
    prefix,
    s3Url: api.url,
    sesUrl: api.url,
    ...overrides,
  });
  const put = (key: string, messageId: string) =>
    bucket.set(`${prefix}${key}`, { at: nextTime(), raw: rawMail('a@example.com', messageId) });
  const deliver = async (messageId: string) => void put(randomUUID(), messageId);
  return { transport, deliver, put };
}

transportContract('ses', () => ({ ...harness(), received }));

describe('ses', () => {
  it('reads odd names, and skips the file SES makes to test the bucket', async () => {
    const { transport, put } = harness();
    put('AMAZON_SES_SETUP_NOTIFICATION', '<setup@example.org>');
    put("a b&c's (1)", '<odd@example.org>');
    const { messages } = await transport.fetchSince(null);
    expect(messages.map((m) => m.raw.toString())).toEqual([
      expect.stringContaining('<odd@example.org>'),
    ]);
  });

  it('refuses keys that may not read the bucket', async () => {
    const { transport } = harness({ accessKeyId: 'WRONG' });
    await expect(transport.verify()).rejects.toThrow('Amazon S3 refused.');
  });
});
