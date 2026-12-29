import { strings } from '@tilde/shared/strings';
import { checked, cutToLimit, poll, request } from './http';
import { sendSmtp, type ServerConfig, verifySmtp } from './smtp';
import type { InboundMessage, MailTransport } from './types';

export interface PostmarkConfig {
  /** The server API token of the Postmark server that receives for this mailbox. */
  serverToken: string;
  /** The password in the webhook's URL. Postmark signs nothing. */
  webhookSecret: string;
  apiUrl?: string;
  smtp?: ServerConfig;
  batchSize?: number;
  maxMessageBytes?: number;
  pollIntervalMs?: number;
}

/** Mail waiting to be filed, as the webhook left it. Names sort in the order it came. */
export interface MailSpool {
  list(): Promise<string[]>;
  get(name: string): Promise<Buffer>;
  remove(name: string): Promise<void>;
}

/** How long filed mail stays, in case the cursor has to be taken back. */
const KEEP_MS = 7 * 24 * 60 * 60_000;

/** A spool name starts with when its mail came. */
const timeOf = (name: string) => Number(name.split('-')[0]);

/**
 * Postmark keeps no copy of received mail that can be read back whole, so it arrives by webhook
 * and waits in a spool. Mail leaves through Postmark's SMTP server.
 */
export function postmarkTransport(config: PostmarkConfig, spool: MailSpool): MailTransport {
  const {
    serverToken,
    apiUrl = 'https://api.postmarkapp.com',
    smtp = {
      host: 'smtp.postmarkapp.com',
      port: 587,
      security: 'starttls',
      auth: { user: serverToken, password: serverToken },
    },
    batchSize = 50,
    maxMessageBytes = 40 * 1024 * 1024,
    pollIntervalMs = 30_000,
  } = config;

  return {
    type: 'postmark',

    async fetchSince(cursor, { folder = 'inbox', upTo } = {}) {
      let last = cursor ?? '';
      const messages: InboundMessage[] = [];
      if (folder === 'sent') return { messages, nextCursor: last };
      const names = await spool.list();
      const waiting = names.filter((n) => n > last && (upTo === undefined || n <= upTo));
      for (const name of waiting.slice(0, batchSize)) {
        const content = cutToLimit(await spool.get(name), maxMessageBytes);
        messages.push({
          providerMessageId: name,
          receivedAt: new Date(timeOf(name)),
          ...content,
        });
        last = name;
      }
      // Filed long ago.
      for (const name of names) {
        if (cursor && name < cursor && Date.now() - timeOf(name) > KEEP_MS) {
          await spool.remove(name);
        }
      }
      return { messages, nextCursor: last };
    },

    async latestCursor(folder = 'inbox') {
      return folder === 'inbox' ? ((await spool.list()).at(-1) ?? '') : '';
    },

    // Without this header Postmark puts its own Message-ID on the mail.
    send: (message) =>
      sendSmtp(smtp, { ...message, headers: { ...message.headers, 'X-PM-KeepID': 'true' } }),

    watch: (onChange) => poll(onChange, pollIntervalMs),

    async verify() {
      await checked(
        request('Postmark', `${apiUrl}/server`, {
          headers: { Accept: 'application/json', 'X-Postmark-Server-Token': serverToken },
        }),
        { refused: strings.errors.postmarkBadToken, unreachable: strings.errors.postmarkSilent },
      );
      await verifySmtp(smtp);
    },

    capabilities: () => ({ push: true, labels: false, threads: false }),
  };
}
