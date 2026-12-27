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
}

/** Where the exchange with the customer stands. */
export type Stage = 'new' | 'responded' | 'followup';

export interface Card {
  id: number;
  subject: string;
  status: Status;
  stage: Stage;
  assigneeName: string | null;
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
  assigneeId: number | null;
  snoozedUntil: string | null;
  mergedIntoId: number | null;
  needsReview: boolean;
  customer: Customer;
  participants: { address: string; role: 'from' | 'to' | 'cc' }[];
  tags: string[];
}

export interface Message {
  id: number;
  direction: 'inbound' | 'outbound' | 'note';
  authorAgentId: number | null;
  bodyText: string;
  bodyHtml: string | null;
  sentStatus: 'queued' | 'sending' | 'sent' | 'failed' | null;
  createdAt: string;
  attachments: { id: number; filename: string; size: number }[];
}
