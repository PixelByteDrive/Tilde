export interface Health {
  status: 'ok';
}

/** What the API returns, as the web app reads it. */
export type Status = 'open' | 'snoozed' | 'closed' | 'spam' | 'trash';

export interface Agent {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'agent';
  /** False once an admin has taken their access away. */
  hasAccess: boolean;
  /** Has not chosen a password yet. */
  invited: boolean;
}

export interface Mailbox {
  id: number;
  address: string;
  /** Shown as the sender of its mail. */
  fromName: string | null;
  transportType: string;
  /** Its history is still being brought in. */
  importing: boolean;
  lastActivity: string | null;
}

/** Whoever is signed in. Only they are told their signature. */
export interface Me extends Agent {
  signature: string | null;
}

/** Whether mail to a Resend mailbox can arrive, and the MX record it needs. */
export interface Receiving {
  state: 'ready' | 'waiting' | 'disabled' | 'missing';
  domain: string;
  record: { name: string; value: string; priority: number } | null;
  /** A webhook signing secret is saved, so new mail is read at once. */
  webhook: boolean;
}

/** Where the exchange with the customer stands. */
export type Stage = 'new' | 'waiting' | 'replied';

export interface Card {
  id: number;
  subject: string;
  status: Status;
  stage: Stage;
  /** Its messages may belong to different tickets, and nobody has checked yet. */
  needsReview: boolean;
  assigneeIds: number[];
  assigneeNames: string[];
  customerName: string | null;
  customerEmail: string;
  activity: string;
  unread: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface View {
  id: number | null;
  name: string;
  count: number;
  capped: boolean;
  /** Everyone sees it. Otherwise it is only yours. */
  shared: boolean;
}

export interface Customer {
  id: number;
  primaryEmail: string;
  name: string | null;
  customFields: Record<string, unknown>;
}

export interface Conversation {
  id: number;
  subject: string;
  status: Status;
  stage: Stage;
  assigneeIds: number[];
  snoozedUntil: string | null;
  mergedIntoId: number | null;
  needsReview: boolean;
  customer: Customer;
  participants: { address: string; role: 'from' | 'to' | 'cc' }[];
  /** Who a reply goes to unless someone chooses otherwise. */
  replyTo: { to: string[]; cc: string[] };
  tags: string[];
}

export interface Message {
  id: number;
  direction: 'inbound' | 'outbound' | 'note';
  authorAgentId: number | null;
  /** The customer or agent who wrote it. Null for automatic mail, or mail from another app. */
  author: { name: string | null; email: string } | null;
  bodyText: string;
  bodyHtml: string | null;
  sentStatus: 'queued' | 'sending' | 'sent' | 'failed' | null;
  createdAt: string;
  attachments: { id: number; filename: string; size: number }[];
}

/** A file that has been uploaded and not sent yet. */
export interface Upload {
  id: number;
  filename: string;
  size: number;
}

export interface DraftRecipients {
  to: string[];
  cc: string[];
  bcc: string[];
  /** What is in each box and is not an address yet. */
  typed: { to: string; cc: string; bcc: string };
}

/** Something someone is writing. Only they can see it. */
export interface Draft {
  id: string;
  kind: 'reply' | 'note' | 'new';
  /** Null for a new message. */
  conversationId: number | null;
  html: string;
  /** Null for a reply that goes to whoever the ticket suggests. */
  recipients: DraftRecipients | null;
  subject: string;
  mailboxId: number | null;
  leaveOutSignature: boolean;
  files: Upload[];
  /** New on every save. The next save names it, so that it cannot undo a newer one. */
  version: string;
  updatedAt: string;
}
