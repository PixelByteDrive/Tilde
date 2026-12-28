export interface InboundMessage {
  /** The provider's ID, unique within one mailbox. Dedupe on RFC Message-ID instead. */
  providerMessageId: string;
  receivedAt: Date;
  /** Unparsed MIME. Store it before parsing. */
  raw: Buffer;
  /** The message was over the size limit, so `raw` holds its headers only. */
  oversized: boolean;
}

export interface OutboundMessage {
  from: { address: string; name?: string };
  to: string[];
  cc?: string[];
  /** Gets the mail, and is named in no header. */
  bcc?: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: { filename: string; contentType: string; content: Buffer }[];
  messageId: string;
  inReplyTo?: string;
  references?: string[];
  /** Deliver to these only, leaving the To and Cc headers as they are, and Bcc unmentioned. */
  envelopeTo?: string[];
  /** Sets `Auto-Submitted`, for mail no person wrote. */
  autoSubmitted?: boolean;
  headers?: Record<string, string>;
}

export interface SendResult {
  providerMessageId?: string;
  /** Recipients the server refused while accepting others. */
  rejected: string[];
}

export type Folder = 'inbox' | 'sent';

export interface FetchOptions {
  /** Defaults to the inbox. A mailbox without a Sent folder returns nothing for `sent`. */
  folder?: Folder;
  /** Return nothing that came after this cursor, taken from `latestCursor`. */
  upTo?: string;
}

export interface TransportCapabilities {
  push: boolean;
  labels: boolean;
  threads: boolean;
}

export interface MailTransport {
  readonly type: string;
  /**
   * Returns mail after an opaque cursor, oldest first. It changes nothing on the server, so the
   * same cursor returns the same mail again. Results are batched: call with `nextCursor` until
   * `messages` is empty.
   */
  fetchSince(
    cursor: string | null,
    options?: FetchOptions,
  ): Promise<{ messages: InboundMessage[]; nextCursor: string }>;
  /** A cursor after all mail now in the folder, so that only later mail is fetched. */
  latestCursor(folder?: Folder): Promise<string>;
  send(message: OutboundMessage): Promise<SendResult>;
  /**
   * Calls `onChange` when there may be new mail. It can fire when there is none, so follow it
   * with `fetchSince`. Returns a function that stops watching.
   */
  watch(onChange: () => void): () => Promise<void>;
  /** Throws if the servers cannot be reached or refuse the credentials. */
  verify(): Promise<void>;
  capabilities(): TransportCapabilities;
}
