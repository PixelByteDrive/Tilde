import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import type { Folder, InboundMessage, MailTransport } from './types';

export interface ServerConfig {
  host: string;
  port: number;
  /** `tls` from the first byte, or `starttls` which must succeed. `none` is for local testing. */
  security: 'tls' | 'starttls' | 'none';
  auth?: { user: string; password: string };
}

export interface SmtpImapConfig {
  imap: ServerConfig & { auth: NonNullable<ServerConfig['auth']> };
  smtp: ServerConfig;
  folder?: string;
  /** Found by its special use flag or name when not given. */
  sentFolder?: string;
  batchSize?: number;
  maxMessageBytes?: number;
  pollIntervalMs?: number;
}

export function smtpImapTransport(config: SmtpImapConfig): MailTransport {
  const {
    imap,
    smtp,
    folder = 'INBOX',
    sentFolder,
    batchSize = 50,
    maxMessageBytes = 40 * 1024 * 1024,
    pollIntervalMs = 60_000,
  } = config;

  function imapClient() {
    const client = new ImapFlow({
      host: imap.host,
      port: imap.port,
      secure: imap.security === 'tls',
      doSTARTTLS: imap.security === 'tls' ? undefined : imap.security === 'starttls',
      auth: { user: imap.auth.user, pass: imap.auth.password },
      // The library logs protocol traffic, which includes mail and credentials.
      logger: false,
      maxIdleTime: 5 * 60_000,
    });
    // Failures also reject the pending call. Without a listener they would crash the process.
    client.on('error', () => {});
    return client;
  }

  function smtpClient() {
    return nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.security === 'tls',
      requireTLS: smtp.security === 'starttls',
      ignoreTLS: smtp.security === 'none',
      auth: smtp.auth && { user: smtp.auth.user, pass: smtp.auth.password },
    });
  }

  async function withImap<T>(work: (client: ImapFlow) => Promise<T>): Promise<T> {
    const client = imapClient();
    try {
      await client.connect();
      return await work(client);
    } finally {
      await client.logout().catch(() => client.close());
    }
  }

  /** Runs `work` with the folder open, or returns null if the mailbox has no such folder. */
  function withFolder<T>(name: Folder, work: (client: ImapFlow, validity: string) => Promise<T>) {
    return withImap(async (client) => {
      let path: string | undefined = folder;
      if (name === 'sent') {
        path = sentFolder ?? (await client.list()).find((f) => f.specialUse === '\\Sent')?.path;
      }
      if (!path) return null;
      const lock = await client.getMailboxLock(path, { readOnly: true });
      try {
        if (!client.mailbox) throw new Error(`Cannot open folder ${path}`);
        return await work(client, String(client.mailbox.uidValidity));
      } finally {
        lock.release();
      }
    });
  }

  /** The cursor is "uidValidity:lastUid". */
  function uidOf(cursor: string | null | undefined, validity: string) {
    const [seenValidity, seenUid] = cursor?.split(':') ?? [];
    if (seenValidity !== validity) return null;
    const uid = Number(seenUid);
    if (!Number.isSafeInteger(uid)) throw new Error('Invalid mail cursor');
    return uid;
  }

  async function download(client: ImapFlow, uid: number): Promise<InboundMessage | null> {
    const options = { uid: true } as const;
    const info = await client.fetchOne(uid, { size: true, internalDate: true }, options);
    if (!info) return null; // Deleted since the search.
    const oversized = (info.size ?? 0) > maxMessageBytes;
    const body = await client.fetchOne(
      uid,
      oversized ? { headers: true } : { source: true },
      options,
    );
    const raw = body && (oversized ? body.headers : body.source);
    if (!raw) return null;
    return {
      providerMessageId: String(uid),
      receivedAt: new Date(info.internalDate ?? Date.now()),
      raw,
      oversized,
    };
  }

  return {
    type: 'smtp-imap',

    async fetchSince(cursor, { folder: name = 'inbox', upTo } = {}) {
      const result = await withFolder(name, async (client, validity) => {
        // A new validity means the server renumbered the folder, so start over and let
        // Message-ID dedupe.
        let lastUid = uidOf(cursor, validity) ?? 0;
        const maxUid = uidOf(upTo, validity) ?? Infinity;

        const found = await client.search({ uid: `${lastUid + 1}:*` }, { uid: true });
        // "n:*" includes the newest message even when its UID is below n.
        const uids = (found || [])
          .filter((uid) => uid > lastUid && uid <= maxUid)
          .sort((a, b) => a - b)
          .slice(0, batchSize);

        const messages: InboundMessage[] = [];
        for (const uid of uids) {
          const message = await download(client, uid);
          if (message) messages.push(message);
          lastUid = uid;
        }
        return { messages, nextCursor: `${validity}:${lastUid}` };
      });
      return result ?? { messages: [], nextCursor: cursor ?? '0:0' };
    },

    async latestCursor(name = 'inbox') {
      const latest = await withFolder(name, async (client, validity) => {
        const uidNext = client.mailbox && client.mailbox.uidNext;
        return `${validity}:${(uidNext || 1) - 1}`;
      });
      return latest ?? '0:0';
    },

    async send({ from, envelopeTo, autoSubmitted, ...message }) {
      const client = smtpClient();
      try {
        const info = await client.sendMail({
          ...message,
          from: { address: from.address, name: from.name ?? '' },
          envelope: envelopeTo && { from: from.address, to: envelopeTo },
          headers: autoSubmitted ? { 'Auto-Submitted': 'auto-replied' } : undefined,
          // Message content must never make the server read local files or URLs.
          disableFileAccess: true,
          disableUrlAccess: true,
        });
        return { rejected: info.rejected.map(String) };
      } finally {
        client.close();
      }
    },

    watch(onChange) {
      let client: ImapFlow | undefined;
      let retry: NodeJS.Timeout | undefined;
      let stopped = false;
      // Polling covers servers without IDLE and connections that die silently.
      const poll = setInterval(onChange, pollIntervalMs);

      // A dropped connection can report itself twice. Only one retry may be pending.
      function reconnect() {
        clearTimeout(retry);
        if (!stopped) retry = setTimeout(() => void idle(), 5000);
      }

      async function idle() {
        const current = (client = imapClient());
        current.on('exists', () => onChange());
        current.on('close', reconnect);
        try {
          await current.connect();
          await current.mailboxOpen(folder, { readOnly: true });
          onChange(); // Anything that arrived while disconnected.
          await current.idle();
        } catch {
          current.close();
          reconnect();
        }
      }
      void idle();

      return async () => {
        stopped = true;
        clearInterval(poll);
        clearTimeout(retry);
        client?.close();
      };
    },

    async verify() {
      await withImap(async (client) => {
        await client.mailboxOpen(folder, { readOnly: true });
      });
      const client = smtpClient();
      try {
        await client.verify();
      } finally {
        client.close();
      }
    },

    capabilities: () => ({ push: true, labels: false, threads: false }),
  };
}
