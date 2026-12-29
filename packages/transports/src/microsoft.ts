import { strings } from '@tilde/shared/strings';
import { composeMime } from './compose';
import { checked, HttpError, orNull, poll, readRaw, request } from './http';
import { accessTokens, type OAuthConfig } from './oauth';
import type { Folder, InboundMessage, MailTransport, OutboundMessage } from './types';

export interface MicrosoftConfig extends OAuthConfig {
  /** The support address: the signed-in account's own, or a mailbox shared with it. */
  address: string;
  /** Set when the address is a mailbox shared with whoever signed in. */
  shared?: boolean;
  /** The directory to sign in to. */
  tenant?: string;
  apiUrl?: string;
  tokenUrl?: string;
  batchSize?: number;
  maxMessageBytes?: number;
  pollIntervalMs?: number;
}

export const MICROSOFT_SCOPES =
  'offline_access User.Read Mail.ReadWrite Mail.Send Mail.ReadWrite.Shared Mail.Send.Shared';

export const microsoftLogin = (tenant = 'organizations') =>
  `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0`;

/**
 * Where reading has got to. History is listed oldest first by time. New mail is followed with a
 * delta query, which also sees mail that turns up out of order.
 */
type Cursor =
  | { mode: 'list'; at: string; ids: string[] }
  | {
      mode: 'delta';
      /** Null asks for a new query from `since`. */
      link: string | null;
      /** The link is where a finished round left off. */
      done: boolean;
      since: string;
      /** Already there at `since`. */
      ids: string[];
      /** The newest seen, where the next query would start. */
      newest: string;
      newestIds: string[];
      count: number;
    };

interface Item {
  id: string;
  receivedDateTime: string;
  '@removed'?: unknown;
}
interface Page {
  value: Item[];
  '@odata.nextLink'?: string;
  '@odata.deltaLink'?: string;
}

const EPOCH = '1970-01-01T00:00:00Z';
const FOLDERS = { inbox: 'inbox', sent: 'sentitems' };
/** A filtered delta query stops at 5000 messages, so a new one is started well before that. */
const RENEW_AFTER = 1000;
/** Graph takes this much MIME in one request. Larger mail is built up as a draft. */
const MIME_LIMIT = 3 * 1024 * 1024;
const CHUNK = 10 * 320 * 1024;

const time = (value: string) => Date.parse(value);

function read(cursor: string): Cursor {
  const parsed = JSON.parse(cursor) as Cursor;
  if (parsed.mode !== 'list' && parsed.mode !== 'delta') throw new Error('Invalid mail cursor');
  return parsed;
}

const deltaFrom = (since: string, ids: string[]): Cursor => ({
  mode: 'delta',
  link: null,
  done: false,
  since,
  ids,
  newest: since,
  newestIds: ids,
  count: 0,
});

/** Reads and sends an Outlook mailbox through Microsoft Graph. */
export function microsoftTransport(
  config: MicrosoftConfig,
  onRefreshToken?: (token: string) => Promise<void>,
): MailTransport {
  const {
    apiUrl = 'https://graph.microsoft.com/v1.0',
    batchSize = 50,
    maxMessageBytes = 40 * 1024 * 1024,
    pollIntervalMs = 30_000,
  } = config;
  const tokenUrl = config.tokenUrl ?? `${microsoftLogin(config.tenant)}/token`;
  const accessToken = accessTokens(config, tokenUrl, onRefreshToken);
  const user = config.shared ? `/users/${encodeURIComponent(config.address)}` : '/me';

  async function graph(path: string, init: RequestInit = {}, timeoutMs?: number) {
    const url = path.startsWith('/') ? `${apiUrl}${user}${path}` : path;
    // The token goes to Graph only, whatever a stored link says.
    if (new URL(url).origin !== new URL(apiUrl).origin) throw new Error('Microsoft: bad link');
    const headers = {
      // Ids that stay the same when a message is moved between folders.
      Prefer: `IdType="ImmutableId", odata.maxpagesize=${batchSize}`,
      ...init.headers,
      Authorization: `Bearer ${await accessToken()}`,
    };
    return request('Microsoft', url, { ...init, headers }, timeoutMs);
  }
  const json = async <T>(path: string) => (await (await graph(path)).json()) as T;

  const folderPath = (folder: Folder) => `/mailFolders/${FOLDERS[folder]}/messages`;

  async function download(item: Item): Promise<InboundMessage | null> {
    const id = encodeURIComponent(item.id);
    const response = await orNull(graph(`/messages/${id}/$value`, {}, 120_000));
    if (!response) return null; // Deleted since it was listed.
    const content = await readRaw(response, maxMessageBytes);
    const receivedAt = new Date(item.receivedDateTime);
    return { providerMessageId: item.id, receivedAt, ...content };
  }

  async function downloadAll(items: Item[]) {
    const messages: InboundMessage[] = [];
    for (const item of items) {
      const message = await download(item);
      if (message) messages.push(message);
    }
    return messages;
  }

  async function list(folder: Folder, cursor: string | null, upTo?: string) {
    const from: Cursor = cursor ? read(cursor) : { mode: 'list', at: EPOCH, ids: [] };
    if (from.mode !== 'list') throw new Error('Invalid mail cursor');
    const until = upTo ? read(upTo) : null;
    const filter = [`receivedDateTime ge ${from.at}`];
    if (until?.mode === 'delta') filter.push(`receivedDateTime le ${until.since}`);
    const query = new URLSearchParams({
      $filter: filter.join(' and '),
      $orderby: 'receivedDateTime asc',
      $select: 'id,receivedDateTime',
      // Room for those at the cursor's own time, which were read before.
      $top: String(batchSize + from.ids.length),
    });
    const { value } = await json<Page>(`${folderPath(folder)}?${query}`);
    const fresh = value.filter((item) => !from.ids.includes(item.id)).slice(0, batchSize);
    let { at, ids } = from;
    for (const item of fresh) {
      if (time(item.receivedDateTime) > time(at)) [at, ids] = [item.receivedDateTime, []];
      ids = [...ids, item.id];
    }
    const next: Cursor = { mode: 'list', at, ids };
    const nextCursor = fresh.length ? JSON.stringify(next) : (cursor ?? JSON.stringify(next));
    return { messages: await downloadAll(fresh), nextCursor };
  }

  async function follow(folder: Folder, cursor: string, from: Cursor & { mode: 'delta' }) {
    const query = new URLSearchParams({
      changeType: 'created',
      $select: 'id,receivedDateTime',
      $filter: `receivedDateTime ge ${from.since}`,
    });
    let page: Page;
    try {
      page = await json<Page>(from.link ?? `${folderPath(folder)}/delta?${query}`);
    } catch (error) {
      // The link is too old to carry on from.
      if (!(error instanceof HttpError && error.status === 410 && from.link)) throw error;
      const again = deltaFrom(from.newest, from.newestIds);
      return { messages: [], nextCursor: JSON.stringify(again) };
    }
    const items = page.value
      .filter((item) => !item['@removed'])
      .filter((item) => time(item.receivedDateTime) >= time(from.since))
      .filter((item) => !from.ids.includes(item.id))
      .sort((a, b) => time(a.receivedDateTime) - time(b.receivedDateTime));
    const done = !page['@odata.nextLink'];
    // Every answer has a new link. Saving it when there is nothing new would never end.
    if (done && from.done && items.length === 0) return { messages: [], nextCursor: cursor };

    let { newest, newestIds } = from;
    for (const item of items) {
      if (time(item.receivedDateTime) > time(newest)) {
        [newest, newestIds] = [item.receivedDateTime, []];
      }
      if (time(item.receivedDateTime) === time(newest)) newestIds = [...newestIds, item.id];
    }
    const count = from.count + items.length;
    const link = page['@odata.nextLink'] ?? page['@odata.deltaLink'] ?? null;
    const next: Cursor =
      done && count >= RENEW_AFTER
        ? deltaFrom(newest, newestIds)
        : { ...from, link, done, newest, newestIds, count };
    return { messages: await downloadAll(items), nextCursor: JSON.stringify(next) };
  }

  /** Files too large to go with the draft in one request go up in pieces. */
  async function attach(
    draft: string,
    { filename, contentType, content }: NonNullable<OutboundMessage['attachments']>[number],
  ) {
    const post = async (path: string, body: unknown) => {
      const headers = { 'Content-Type': 'application/json' };
      const init = { method: 'POST', headers, body: JSON.stringify(body) };
      return (await graph(`/messages/${draft}${path}`, init, 120_000)).json();
    };
    if (content.length < MIME_LIMIT) {
      await post('/attachments', {
        '@odata.type': '#microsoft.graph.fileAttachment',
        name: filename,
        contentType,
        contentBytes: content.toString('base64'),
      });
      return;
    }
    const { uploadUrl } = (await post('/attachments/createUploadSession', {
      AttachmentItem: { attachmentType: 'file', name: filename, size: content.length, contentType },
    })) as { uploadUrl: string };
    for (let start = 0; start < content.length; start += CHUNK) {
      const chunk = content.subarray(start, start + CHUNK);
      // The URL carries its own permission, so it gets no token.
      await request(
        'Microsoft',
        uploadUrl,
        {
          method: 'PUT',
          headers: {
            'Content-Range': `bytes ${start}-${start + chunk.length - 1}/${content.length}`,
          },
          body: new Uint8Array(chunk),
        },
        120_000,
      );
    }
  }

  const mimeRequest = async (message: OutboundMessage) => ({
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    // Graph finds the recipients in the headers, Bcc among them.
    body: (await composeMime(message, { keepBcc: true })).toString('base64'),
  });

  return {
    type: 'microsoft',

    async fetchSince(cursor, { folder = 'inbox', upTo } = {}) {
      const from = cursor ? read(cursor) : null;
      if (from?.mode === 'delta') return follow(folder, cursor!, from);
      return list(folder, cursor, upTo);
    },

    async latestCursor(folder = 'inbox') {
      const query = new URLSearchParams({
        $orderby: 'receivedDateTime desc',
        $select: 'id,receivedDateTime',
        $top: '10',
      });
      const { value } = await json<Page>(`${folderPath(folder)}?${query}`);
      const since = value[0]?.receivedDateTime ?? EPOCH;
      const ids = value.filter((item) => item.receivedDateTime === since).map((item) => item.id);
      return JSON.stringify(deltaFrom(since, ids));
    },

    async send(message) {
      const whole = await mimeRequest(message);
      if (whole.body.length <= MIME_LIMIT) {
        await graph('/sendMail', whole, 120_000);
        return { rejected: [] };
      }
      const { attachments = [], ...rest } = message;
      const created = await graph('/messages', await mimeRequest(rest), 120_000);
      const draft = encodeURIComponent(((await created.json()) as { id: string }).id);
      try {
        for (const file of attachments) await attach(draft, file);
      } catch (error) {
        // An unsent draft would sit in the mailbox.
        await graph(`/messages/${draft}`, { method: 'DELETE' }).catch(() => {});
        // Nothing has been sent, so this is safe to try again unless it was refused.
        const failure = error as { responseCode?: number };
        failure.responseCode ??= 400;
        throw failure;
      }
      // Not cleaned up after: if this failed late, the id is now that of the sent copy.
      await graph(`/messages/${draft}/send`, { method: 'POST' });
      return { rejected: [] };
    },

    watch: (onChange) => poll(onChange, pollIntervalMs),

    async verify() {
      await checked(graph('/mailFolders/inbox'), {
        refused: strings.errors.microsoftRefused(config.address),
        unreachable: strings.errors.microsoftSilent,
      });
    },

    capabilities: () => ({ push: false, labels: false, threads: false }),
  };
}
