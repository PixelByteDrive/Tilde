import type { Permission } from './permissions';

export interface Health {
  status: 'ok';
}

/** What the API returns, as the web app reads it. */
export type Status = 'open' | 'snoozed' | 'closed' | 'spam' | 'trash';

export interface Role {
  id: number;
  name: string;
  /** The two roles every install has. Null for one an admin made. */
  builtIn: 'admin' | 'agent' | null;
}

/** A role as admins see it. */
export interface RoleDetail extends Role {
  permissions: Permission[];
  /** How many accounts and integration keys have it. */
  uses: number;
}

export interface Agent {
  id: number;
  name: string;
  email: string;
  role: Role;
  /** False once an admin has taken their access away. */
  hasAccess: boolean;
  /** Has not chosen a password yet. */
  invited: boolean;
}

/** Whoever is signed in. Only they are told their signature. */
export interface SignedIn extends Agent {
  signature: string | null;
}

/** Who is signed in, and what they may do. */
export interface Me {
  agent: SignedIn;
  admin: boolean;
  permissions: Permission[];
}

export interface Mailbox {
  id: number;
  address: string;
  /** Shown as the sender of its mail. */
  fromName: string | null;
  /** `block` keeps the blocklist out. `allow` lets only the allowlist in. */
  filterMode: 'block' | 'allow';
  transportType: string;
  /** Its history is still being brought in. */
  importing: boolean;
  lastActivity: string | null;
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
  authorCustomerId: number | null;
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
  /** The ticket a new message sends something on from. */
  forwardOf: number | null;
  files: Upload[];
  /** New on every save. The next save names it, so that it cannot undo a newer one. */
  version: string;
  updatedAt: string;
}

/** What a new message begins with when it sends on a message, or a whole ticket. */
export interface Forward {
  subject: string;
  /** The message as text to edit, under the usual lines about it. */
  html: string;
  mailboxId: number;
  files: Upload[];
  /** The names of files that did not fit. */
  leftOut: string[];
}

/** Something to tell the person who is signed in, unless they turned that off. */
export interface Notification {
  /** Of the event, so the same in every tab and every time it is asked for. */
  id: number;
  kind: 'new' | 'answer' | 'assigned';
  conversationId: number;
  subject: string;
  customer: string;
  /** Who assigned it. Null for a rule. */
  by: string | null;
}

/** How many tickets one request can change. */
export const MAX_BULK = 200;

/** What is needed to put a ticket back as it was. Only what the change touched is in it. */
export interface TicketState {
  status?: { is: Status; snoozedUntil: string | null };
  assigneeIds?: number[];
  tags?: string[];
  /** The last message this person has read. */
  read?: number | null;
}
/** Undoes one change, as long as the ticket is still how that left it. */
export interface BulkUndo {
  id: number;
  now: TicketState;
  before: TicketState;
}
export interface BulkResult {
  id: number;
  ok: boolean;
  /** Why it could not be changed. */
  error?: string;
  /** Left out when nothing changed. */
  undo?: BulkUndo;
}

export interface MailFilter {
  id: number;
  list: 'block' | 'allow';
  /** An address or a domain. */
  value: string;
  /** Null applies to every mailbox. */
  mailboxId: number | null;
}

/** Mail a filter kept out. */
export interface Held {
  id: number;
  mailboxId: number;
  sender: string;
  subject: string;
  /** The blocklist entry that caught it. Null is a sender who is not on the allowlist. */
  matched: string | null;
  receivedAt: string;
}
