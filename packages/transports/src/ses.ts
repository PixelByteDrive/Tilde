import { strings } from '@tilde/shared/strings';
import { type AwsKey, encodeRfc3986, signAws } from './aws';
import { composeMime } from './compose';
import { checked, orNull, poll, readRaw, request } from './http';
import type { InboundMessage, MailTransport } from './types';
import { advance, listFrom, markAll, pick, readMark } from './window';

export interface SesConfig extends AwsKey {
  /** Where a receipt rule puts received mail. */
  bucket: string;
  /** Only objects under this, so that one bucket can serve several mailboxes. */
  prefix?: string;
  s3Url?: string;
  sesUrl?: string;
  batchSize?: number;
  maxMessageBytes?: number;
  pollIntervalMs?: number;
}

const XML: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (value: string) =>
  value.replace(/&(#x?[0-9a-f]+|\w+);/gi, (entity, name: string) => {
    if (name[0] !== '#') return XML[name] ?? entity;
    const hex = name[1]?.toLowerCase() === 'x';
    return String.fromCodePoint(parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10));
  });
/** The text of the first element of a name. S3's answers are simple enough for this. */
const tag = (xml: string, name: string) => {
  const found = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
  return found && unescape(found[1]!);
};

/**
 * Receives what SES puts in an S3 bucket and sends through the SES API. SES puts its own
 * Message-ID on sent mail, and there is no Sent folder.
 */
export function sesTransport(config: SesConfig): MailTransport {
  const {
    region,
    bucket,
    prefix = '',
    s3Url = `https://s3.${region}.amazonaws.com`,
    sesUrl = `https://email.${region}.amazonaws.com`,
    batchSize = 50,
    maxMessageBytes = 40 * 1024 * 1024,
    pollIntervalMs = 30_000,
  } = config;

  function s3(path: string, query: Record<string, string> = {}) {
    const url = new URL(`${s3Url}/${encodeRfc3986(bucket)}${path}`);
    url.search = new URLSearchParams(query).toString();
    const headers = signAws(config, 's3', url);
    return request('Amazon S3', url.href, { headers }, 120_000);
  }

  function ses(path: string, body?: unknown) {
    const url = new URL(`${sesUrl}${path}`);
    const method = body === undefined ? 'GET' : 'POST';
    const text = body === undefined ? '' : JSON.stringify(body);
    const headers = signAws(config, 'ses', url, {
      method,
      body: text,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
    });
    const init = { method, headers, ...(body !== undefined && { body: text }) };
    return request('Amazon SES', url.href, init, 120_000);
  }

  /** Every object under the prefix. S3 can only list by name, and SES names are random. */
  async function objects() {
    const found: { id: string; at: number }[] = [];
    let token: string | null = null;
    do {
      const response = await s3('', {
        'list-type': '2',
        ...(prefix && { prefix }),
        ...(token && { 'continuation-token': token }),
      });
      const xml = await response.text();
      for (const [, entry] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const id = tag(entry!, 'Key')!;
        // Made by SES to test that it may write here.
        if (id.endsWith('AMAZON_SES_SETUP_NOTIFICATION')) continue;
        found.push({ id, at: Date.parse(tag(entry!, 'LastModified')!) });
      }
      token = tag(xml, 'IsTruncated') === 'true' ? tag(xml, 'NextContinuationToken') : null;
    } while (token);
    return found;
  }

  return {
    type: 'ses',

    async fetchSince(cursor, { folder = 'inbox', upTo } = {}) {
      const messages: InboundMessage[] = [];
      let mark = readMark(cursor);
      let nextCursor = cursor ?? JSON.stringify(mark);
      if (folder === 'sent') return { messages, nextCursor };
      const items = (await objects()).filter(({ at }) => at >= listFrom(mark));
      for (const item of pick(items, mark, batchSize, upTo ? readMark(upTo) : undefined)) {
        const key = item.id.split('/').map(encodeRfc3986).join('/');
        const response = await orNull(s3(`/${key}`));
        // Null if it was removed since it was listed.
        if (response) {
          const content = await readRaw(response, maxMessageBytes);
          messages.push({ providerMessageId: item.id, receivedAt: new Date(item.at), ...content });
        }
        mark = advance(mark, item);
        nextCursor = JSON.stringify(mark);
      }
      return { messages, nextCursor };
    },

    async latestCursor(folder = 'inbox') {
      return JSON.stringify(markAll(folder === 'inbox' ? await objects() : []));
    },

    async send(message) {
      const { to, cc, bcc, envelopeTo, from } = message;
      const response = await ses('/v2/email/outbound-emails', {
        FromEmailAddress: from.address,
        Destination: envelopeTo
          ? { BccAddresses: envelopeTo }
          : { ToAddresses: to, CcAddresses: cc, BccAddresses: bcc },
        Content: { Raw: { Data: (await composeMime(message)).toString('base64') } },
      });
      const { MessageId } = (await response.json().catch(() => ({}))) as { MessageId?: string };
      return { providerMessageId: MessageId, rejected: [] };
    },

    watch: (onChange) => poll(onChange, pollIntervalMs),

    async verify() {
      await checked(s3('', { 'list-type': '2', 'max-keys': '1', ...(prefix && { prefix }) }), {
        refused: strings.errors.sesBucketRefused,
        unreachable: strings.errors.sesSilent,
      });
      await checked(ses('/v2/email/account'), {
        refused: strings.errors.sesSendRefused,
        unreachable: strings.errors.sesSilent,
      });
    },

    capabilities: () => ({ push: false, labels: false, threads: false }),
  };
}
