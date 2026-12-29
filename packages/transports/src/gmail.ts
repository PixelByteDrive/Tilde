import { strings } from '@tilde/shared/strings';
import { composeMime } from './compose';
import { checked, cutToLimit, HttpError, orNull, poll, request } from './http';
import { accessTokens, type OAuthConfig } from './oauth';
import type { Folder, InboundMessage, MailTransport } from './types';

export interface GmailConfig extends OAuthConfig {
  apiUrl?: string;
  tokenUrl?: string;
  batchSize?: number;
  maxMessageBytes?: number;
  pollIntervalMs?: number;
}

export const GMAIL_SCOPES =
  'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send';
export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

const LABELS = { inbox: 'INBOX', sent: 'SENT' };

/**
 * Where reading has got to. History is listed by time, then new mail is followed by history id.
 * `at` is the newest time seen, to list from if Gmail forgets the history.
 */
type Cursor =
  // `resume` goes back to following the history once the listing has caught up.
  | { mode: 'list'; at: number; ids: string[]; resume?: true }
  | { mode: 'history'; id: string; page?: string; at: number };

interface Ref {
  id: string;
  labelIds?: string[];
}
interface Message extends Ref {
  internalDate: string;
  sizeEstimate?: number;
  raw?: string;
  payload?: { headers?: { name: string; value: string }[] };
}

function read(cursor: string): Cursor {
  const parsed = JSON.parse(cursor) as Cursor;
  if (parsed.mode !== 'list' && parsed.mode !== 'history') throw new Error('Invalid mail cursor');
  return parsed;
}

/** Reads and sends a Gmail or Google Workspace mailbox. */
export function gmailTransport(
  config: GmailConfig,
  onRefreshToken?: (token: string) => Promise<void>,
): MailTransport {
  const {
    apiUrl = 'https://gmail.googleapis.com',
    tokenUrl = GOOGLE_TOKEN_URL,
    batchSize = 50,
    maxMessageBytes = 40 * 1024 * 1024,
    pollIntervalMs = 30_000,
  } = config;
  const accessToken = accessTokens(config, tokenUrl, onRefreshToken);
  const base = `${apiUrl}/gmail/v1/users/me`;

  async function call(url: string, init: RequestInit = {}, timeoutMs?: number) {
    const headers = { ...init.headers, Authorization: `Bearer ${await accessToken()}` };
    return request('Gmail', url, { ...init, headers }, timeoutMs);
  }
  const json = async <T>(path: string) => (await (await call(`${base}${path}`)).json()) as T;

  const get = (id: string, format: 'raw' | 'minimal' | 'metadata') =>
    orNull(json<Message>(`/messages/${encodeURIComponent(id)}?format=${format}`));

  /** Null for a message deleted since it was listed. */
  async function download(id: string): Promise<InboundMessage | null> {
    const info = await get(id, 'minimal');
    if (!info) return null;
    const whole = (info.sizeEstimate ?? 0) <= maxMessageBytes;
    const message = await get(id, whole ? 'raw' : 'metadata');
    if (!message) return null;
    const content = whole
      ? cutToLimit(Buffer.from(message.raw!, 'base64url'), maxMessageBytes)
      : {
          raw: Buffer.from(
            `${(message.payload?.headers ?? []).map((h) => `${h.name}: ${h.value}`).join('\r\n')}\r\n\r\n`,
          ),
          oversized: true,
        };
    return { providerMessageId: id, receivedAt: new Date(Number(info.internalDate)), ...content };
  }

  /** What is left to read of a listing, kept so that a long history is listed only once. */
  let listed: { cursor: string; folder: Folder; upTo?: string; ids: string[] } | undefined;

  /** Every id from a time on, oldest first. Gmail lists only newest first. */
  async function idsSince(folder: Folder, at: number) {
    const ids: string[] = [];
    let token: string | undefined;
    do {
      const query = new URLSearchParams({
        labelIds: LABELS[folder],
        maxResults: '500',
        // In whole seconds, and not including the second itself.
        ...(at > 0 && { q: `after:${Math.floor(at / 1000) - 1}` }),
        ...(token && { pageToken: token }),
      });
      const page = await json<{ messages?: Ref[]; nextPageToken?: string }>(`/messages?${query}`);
      ids.push(...(page.messages ?? []).map((m) => m.id));
      token = page.nextPageToken;
    } while (token);
    return ids.reverse();
  }

  async function list(folder: Folder, cursor: string | null, upTo?: string) {
    const from: Cursor = cursor ? read(cursor) : { mode: 'list', at: 0, ids: [] };
    if (from.mode !== 'list') throw new Error('Invalid mail cursor');
    const kept =
      listed?.cursor === cursor && listed.folder === folder && listed.upTo === upTo
        ? listed.ids
        : [];
    const queue = kept.length ? kept : await idsSince(folder, from.at);
    const until = upTo ? read(upTo).at : Infinity;
    const messages: InboundMessage[] = [];
    let { at, ids } = from;
    let used = 0;
    let moved = false;
    for (const id of queue) {
      if (messages.length === batchSize) break;
      used++;
      if (from.ids.includes(id)) continue;
      const message = await download(id);
      if (!message) continue;
      const when = message.receivedAt.getTime();
      if (when < from.at || when > until) continue;
      if (when > at) [at, ids] = [when, []];
      if (when === at) ids = [...ids, id];
      messages.push(message);
      moved = true;
    }
    const next: Cursor = { mode: 'list', at, ids, resume: from.resume };
    const nextCursor = moved ? JSON.stringify(next) : (cursor ?? JSON.stringify(next));
    listed = { cursor: nextCursor, folder, upTo, ids: queue.slice(used) };
    return { messages, nextCursor };
  }

  async function follow(folder: Folder, cursor: string, from: Cursor & { mode: 'history' }) {
    const label = LABELS[folder];
    const query = new URLSearchParams(<[string, string][]>[
      ['startHistoryId', from.id],
      ['labelId', label],
      ['historyTypes', 'messageAdded'],
      // Moved into the inbox, out of spam for one.
      ['historyTypes', 'labelAdded'],
      ['maxResults', String(batchSize)],
      ...(from.page ? [['pageToken', from.page]] : []),
    ]);
    let answer: {
      history?: {
        messagesAdded?: { message: Ref }[];
        labelsAdded?: { message: Ref; labelIds?: string[] }[];
      }[];
      historyId: string;
      nextPageToken?: string;
    };
    try {
      answer = await json(`/history?${query}`);
    } catch (error) {
      // Gmail keeps history for a limited time. Carry on by time instead.
      if (!(error instanceof HttpError && error.status === 404)) throw error;
      const again: Cursor = { mode: 'list', at: from.at, ids: [], resume: true };
      return { messages: [], nextCursor: JSON.stringify(again) };
    }
    const ids = new Set(
      (answer.history ?? []).flatMap(({ messagesAdded = [], labelsAdded = [] }) => [
        ...messagesAdded
          .filter((a) => a.message.labelIds?.includes(label))
          .map((a) => a.message.id),
        ...labelsAdded.filter((a) => a.labelIds?.includes(label)).map((a) => a.message.id),
      ]),
    );
    const messages: InboundMessage[] = [];
    let { at } = from;
    for (const id of ids) {
      const message = await download(id);
      if (!message) continue;
      at = Math.max(at, message.receivedAt.getTime());
      messages.push(message);
    }
    const next: Cursor = answer.nextPageToken
      ? { mode: 'history', id: from.id, page: answer.nextPageToken, at }
      : { mode: 'history', id: answer.historyId, at };
    const unchanged = next.mode === 'history' && next.id === from.id && !next.page && !from.page;
    return { messages, nextCursor: unchanged ? cursor : JSON.stringify(next) };
  }

  return {
    type: 'gmail',

    async fetchSince(cursor, { folder = 'inbox', upTo } = {}) {
      const from = cursor ? read(cursor) : null;
      if (from?.mode === 'history') return follow(folder, cursor!, from);
      if (from?.mode !== 'list' || !from.resume) return list(folder, cursor, upTo);
      // Taken before the listing, so that nothing can arrive unseen between the two.
      const latest = await this.latestCursor(folder);
      const result = await list(folder, cursor, upTo);
      return result.messages.length === 0 ? { messages: [], nextCursor: latest } : result;
    },

    async latestCursor(folder = 'inbox') {
      // Before looking for the newest, so that nothing can fall between the two.
      const { historyId } = await json<{ historyId: string }>('/profile');
      const query = new URLSearchParams({ labelIds: LABELS[folder], maxResults: '1' });
      const { messages = [] } = await json<{ messages?: Ref[] }>(`/messages?${query}`);
      const newest = messages[0] && (await get(messages[0].id, 'minimal'));
      const at = newest ? Number(newest.internalDate) : 0;
      return JSON.stringify({ mode: 'history', id: historyId, at } satisfies Cursor);
    },

    async send(message) {
      const response = await call(
        `${apiUrl}/upload/gmail/v1/users/me/messages/send?uploadType=media`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'message/rfc822' },
          // Gmail finds the recipients in the headers, and takes Bcc out itself.
          body: new Uint8Array(await composeMime(message, { keepBcc: true })),
        },
        120_000,
      );
      const { id } = (await response.json().catch(() => ({}))) as { id?: string };
      return { providerMessageId: id, rejected: [] };
    },

    watch: (onChange) => poll(onChange, pollIntervalMs),

    async verify() {
      await checked(json('/profile'), {
        refused: strings.errors.gmailRefused,
        unreachable: strings.errors.gmailSilent,
      });
    },

    capabilities: () => ({ push: false, labels: true, threads: true }),
  };
}
