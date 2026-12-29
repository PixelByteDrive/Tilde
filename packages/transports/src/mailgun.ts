import { strings } from '@tilde/shared/strings';
import { composeMime, recipientsOf } from './compose';
import { checked, cutToLimit, orNull, poll, request } from './http';
import type { InboundMessage, MailTransport } from './types';
import { advance, listFrom, markAll, pick, readMark } from './window';

export interface MailgunConfig {
  apiKey: string;
  /** The sending and receiving domain as Mailgun knows it. */
  domain: string;
  /** Where the domain was made. */
  region: 'us' | 'eu';
  /** The support address. The domain's other mail is left alone. */
  address: string;
  apiUrl?: string;
  batchSize?: number;
  maxMessageBytes?: number;
  pollIntervalMs?: number;
}

const HOSTS = { us: 'https://api.mailgun.net', eu: 'https://api.eu.mailgun.net' };
/** Mailgun keeps stored mail for this long at most. */
const KEPT_MS = 3 * 24 * 60 * 60_000;

interface Event {
  timestamp: number;
  storage?: { url: string; key: string };
  message?: { recipients?: string[] };
}

/**
 * Receives what a route with `store()` keeps at Mailgun, found through the events API, and
 * sends through the messages API. There is no Sent folder.
 */
export function mailgunTransport(config: MailgunConfig): MailTransport {
  const {
    apiKey,
    domain,
    region,
    batchSize = 50,
    maxMessageBytes = 40 * 1024 * 1024,
    pollIntervalMs = 30_000,
  } = config;
  const apiUrl = config.apiUrl ?? HOSTS[region];
  const address = config.address.toLowerCase();
  const Authorization = `Basic ${Buffer.from(`api:${apiKey}`).toString('base64')}`;
  const path = `${apiUrl}/v3/${encodeURIComponent(domain)}`;

  /** A link from Mailgun gets the key only if it leads back to Mailgun. */
  function ours(url: string) {
    const { protocol, hostname } = new URL(url);
    const base = new URL(apiUrl);
    const mailgun = protocol === 'https:' && /(^|\.)mailgun\.(net|org)$/.test(hostname);
    if (!mailgun && new URL(url).origin !== base.origin) {
      throw new Error('Mailgun: a link to somewhere else');
    }
    return url;
  }

  const get = (url: string, headers: Record<string, string> = {}) =>
    request('Mailgun', url, { headers: { Authorization, ...headers } }, 120_000);

  /** This mailbox's stored mail since a time. */
  async function stored(since: number) {
    const begin = Math.max(since, Date.now() - KEPT_MS) / 1000;
    const query = new URLSearchParams({
      event: 'stored',
      begin: String(Math.floor(begin)),
      ascending: 'yes',
      limit: '300',
    });
    let url = `${path}/events?${query}`;
    const found = new Map<string, { id: string; at: number; url: string }>();
    for (;;) {
      const page = (await (await get(url)).json()) as {
        items: Event[];
        paging?: { next?: string };
      };
      for (const { timestamp, storage, message } of page.items) {
        if (!storage || !message?.recipients?.some((r) => r.toLowerCase() === address)) continue;
        const at = Math.round(timestamp * 1000);
        found.set(storage.key, { id: storage.key, at, url: storage.url });
      }
      if (page.items.length === 0 || !page.paging?.next) return [...found.values()];
      url = ours(page.paging.next);
    }
  }

  async function download(url: string) {
    const response = await orNull(get(ours(url), { Accept: 'message/rfc2822' }));
    if (!response) return null; // Mailgun no longer has it.
    const { 'body-mime': mime } = (await response.json()) as { 'body-mime'?: string };
    if (!mime) throw new Error('Mailgun: no raw message');
    return cutToLimit(Buffer.from(mime), maxMessageBytes);
  }

  return {
    type: 'mailgun',

    async fetchSince(cursor, { folder = 'inbox', upTo } = {}) {
      const messages: InboundMessage[] = [];
      let mark = readMark(cursor);
      let nextCursor = cursor ?? JSON.stringify(mark);
      if (folder === 'sent') return { messages, nextCursor };
      const items = await stored(listFrom(mark));
      for (const item of pick(items, mark, batchSize, upTo ? readMark(upTo) : undefined)) {
        const content = await download(item.url);
        if (content) {
          messages.push({ providerMessageId: item.id, receivedAt: new Date(item.at), ...content });
        }
        mark = advance(mark, item);
        nextCursor = JSON.stringify(mark);
      }
      return { messages, nextCursor };
    },

    async latestCursor(folder = 'inbox') {
      return JSON.stringify(markAll(folder === 'inbox' ? await stored(0) : []));
    },

    async send(message) {
      const form = new FormData();
      form.set('to', recipientsOf(message).join(','));
      const mime = await composeMime(message);
      form.set('message', new Blob([new Uint8Array(mime)]), 'message.mime');
      const init = { method: 'POST', headers: { Authorization }, body: form };
      const response = await request('Mailgun', `${path}/messages.mime`, init, 120_000);
      const { id } = (await response.json().catch(() => ({}))) as { id?: string };
      return { providerMessageId: id, rejected: [] };
    },

    watch: (onChange) => poll(onChange, pollIntervalMs),

    async verify() {
      await checked(get(`${path}/events?limit=1`), {
        refused: strings.errors.mailgunRefused,
        unreachable: strings.errors.mailgunSilent,
      });
    },

    capabilities: () => ({ push: false, labels: false, threads: false }),
  };
}
