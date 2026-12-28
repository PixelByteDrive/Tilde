import { strings } from '@tilde/shared/strings';
import { ConnectionProblem } from './problem';
import { sendSmtp, type ServerConfig, verifySmtp } from './smtp';
import type { InboundMessage, MailTransport } from './types';

export interface ResendConfig {
  /** Needs full access: a sending-only key cannot read received mail. */
  apiKey: string;
  /** The support address. The account's other mail is left alone. */
  address: string;
  /** Signs the webhooks that say mail has arrived. Without it, mail is only polled for. */
  webhookSecret?: string;
  apiUrl?: string;
  smtp?: ServerConfig;
  batchSize?: number;
  maxMessageBytes?: number;
  pollIntervalMs?: number;
}

interface Received {
  id: string;
  to: string[];
  cc?: string[] | null;
  bcc?: string[] | null;
  created_at: string;
}

interface Domain {
  id: string;
  name: string;
}

interface DnsRecord {
  record: string;
  type: string;
  name: string;
  value: string;
  priority?: number;
  status: string;
}

/** Whether mail to the address can reach Resend. */
export interface ResendReceiving {
  /** `missing`: the domain is not in the account. `disabled`: receiving is off for it. */
  state: 'ready' | 'waiting' | 'disabled' | 'missing';
  domain: string;
  /** The MX record to add, once receiving is on. */
  record: { name: string; value: string; priority: number } | null;
}

/** A place in the received list: when the email arrived, and its id to break ties. */
interface Position {
  at: number;
  id: string;
}

const API_URL = 'https://api.resend.com';

const START: Position = { at: 0, id: '' };

const compare = (a: Position, b: Position) => a.at - b.at || a.id.localeCompare(b.id);
const format = ({ at, id }: Position) => `${at}|${id}`;

function parse(cursor: string): Position {
  const [at, id] = cursor.split('|');
  if (id === undefined || !Number.isSafeInteger(Number(at))) throw new Error('Invalid mail cursor');
  return { at: Number(at), id };
}

const positionOf = (email: Received): Position => {
  const at = Date.parse(email.created_at);
  if (Number.isNaN(at)) throw new Error('Resend: unreadable date');
  return { at, id: email.id };
};

/** The body up to `limit` bytes. An oversized one is cut down to its headers. */
async function readRaw(response: Response, limit: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop early cancels the download.
  for await (const chunk of response.body!) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > limit) break;
  }
  const raw = Buffer.concat(chunks);
  if (size <= limit) return { raw, oversized: false };
  const end = raw.indexOf('\r\n\r\n');
  return { raw: raw.subarray(0, end < 0 ? limit : end + 4), oversized: true };
}

/** Reads one thing from the API. Null for something that no longer exists. */
async function get<T>({ apiKey, apiUrl = API_URL }: ResendConfig, path: string): Promise<T | null> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${apiUrl}${path}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) return (await response.json()) as T;
    await response.body?.cancel();
    if (response.status === 404) return null;
    if (response.status !== 429 || attempt === 3) {
      throw new Error(`Resend: HTTP ${response.status}`);
    }
    const seconds = Number(response.headers.get('retry-after')) || 1;
    await new Promise((resolve) => setTimeout(resolve, Math.min(seconds, 10) * 1000));
  }
}

export async function resendReceiving(config: ResendConfig): Promise<ResendReceiving> {
  const domain = config.address.toLowerCase().split('@').at(-1)!;
  let found: Domain | undefined;
  let after: string | undefined;
  do {
    const query = new URLSearchParams({ limit: '100', ...(after && { after }) });
    const page = await get<{ data: Domain[]; has_more?: boolean }>(config, `/domains?${query}`);
    found = page?.data.find((d) => d.name.toLowerCase() === domain);
    after = page?.has_more ? page.data.at(-1)?.id : undefined;
  } while (!found && after);

  const details =
    found &&
    (await get<{ capabilities?: { receiving?: string }; records?: DnsRecord[] }>(
      config,
      `/domains/${encodeURIComponent(found.id)}`,
    ));
  if (!details) return { state: 'missing', domain, record: null };
  // The other MX record is for bounces of sent mail, and is filed under SPF.
  const mx = details.records?.find((r) => r.type === 'MX' && r.record !== 'SPF');
  if (details.capabilities?.receiving !== 'enabled' || !mx) {
    return { state: 'disabled', domain, record: null };
  }
  return {
    state: mx.status === 'verified' ? 'ready' : 'waiting',
    domain,
    record: { name: mx.name, value: mx.value, priority: mx.priority ?? 10 },
  };
}

/**
 * Receives through Resend's API and sends through its SMTP server. Resend has no folders, so
 * there is no Sent history.
 */
export function resendTransport(config: ResendConfig): MailTransport {
  const {
    apiKey,
    smtp = {
      host: 'smtp.resend.com',
      port: 465,
      security: 'tls',
      auth: { user: 'resend', password: apiKey },
    },
    batchSize = 50,
    maxMessageBytes = 40 * 1024 * 1024,
    pollIntervalMs = 30_000,
  } = config;
  const address = config.address.toLowerCase();

  async function page(limit: number, after?: string) {
    const query = new URLSearchParams({ limit: String(limit), ...(after && { after }) });
    const result = await get<{ data: Received[]; has_more: boolean }>(
      config,
      `/emails/receiving?${query}`,
    );
    if (!result) throw new Error('Resend: cannot list received mail');
    return result;
  }

  const addressed = ({ to, cc, bcc }: Received) =>
    [...to, ...(cc ?? []), ...(bcc ?? [])].some(
      // "Name <a@example.com>" or a bare address.
      (entry) => (/<([^<>]*)>\s*$/.exec(entry)?.[1] ?? entry).trim().toLowerCase() === address,
    );

  /** This mailbox's mail after `since`, oldest first. The list is newest first. */
  async function newerThan(since: Position) {
    const found: (Position & { email: Received })[] = [];
    let after: string | undefined;
    for (;;) {
      const { data, has_more } = await page(100, after);
      for (const email of data) {
        const position = positionOf(email);
        if (compare(position, since) > 0 && addressed(email)) found.push({ ...position, email });
      }
      const last = data.at(-1);
      if (!has_more || !last || positionOf(last).at < since.at) break;
      after = last.id;
    }
    return found.sort(compare);
  }

  async function download({ email, at }: { email: Received; at: number }) {
    const full = await get<{ raw: { download_url: string } | null }>(
      config,
      `/emails/receiving/${encodeURIComponent(email.id)}`,
    );
    if (!full) return null; // Deleted since it was listed.
    // Throwing keeps the cursor before it, so it is tried again.
    if (!full.raw) throw new Error(`Resend: no raw message for ${email.id}`);
    // The link is signed, so it gets no API key.
    const response = await fetch(full.raw.download_url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`Resend: download failed with HTTP ${response.status}`);
    const content = await readRaw(response, maxMessageBytes);
    return { providerMessageId: email.id, receivedAt: new Date(at), ...content };
  }

  return {
    type: 'resend',

    async fetchSince(cursor, { folder = 'inbox', upTo } = {}) {
      let last = cursor ? parse(cursor) : START;
      const messages: InboundMessage[] = [];
      if (folder === 'inbox') {
        const max = upTo ? parse(upTo) : null;
        const waiting = (await newerThan(last)).filter((p) => !max || compare(p, max) <= 0);
        for (const next of waiting.slice(0, batchSize)) {
          const message = await download(next);
          if (message) messages.push(message);
          last = next;
        }
      }
      return { messages, nextCursor: format(last) };
    },

    async latestCursor(folder = 'inbox') {
      // The newest email of the whole account will do: everything of ours is at or before it.
      const newest = folder === 'inbox' ? (await page(1)).data[0] : undefined;
      return format(newest ? positionOf(newest) : START);
    },

    send: (message) => sendSmtp(smtp, message),

    watch(onChange) {
      const first = setTimeout(onChange, 0);
      const poll = setInterval(onChange, pollIntervalMs);
      return async () => {
        clearTimeout(first);
        clearInterval(poll);
      };
    },

    async verify() {
      await page(1).catch((error: Error) => {
        throw new ConnectionProblem(
          /HTTP 40[013]/.test(error.message)
            ? strings.errors.resendBadKey
            : strings.errors.resendUnreachable,
        );
      });
      await verifySmtp(smtp);
    },

    capabilities: () => ({ push: false, labels: false, threads: false }),
  };
}
