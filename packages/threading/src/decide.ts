import type { ParsedEmail } from './parse';
import { verifyReplyAddress } from './token';

/** A stored Message-ID that the email refers to. */
export interface KnownMessage {
  rfcMessageId: string;
  conversationId: number;
  lastMessageAt: Date;
}

/** A recent conversation that might be related. */
export interface Candidate {
  conversationId: number;
  subject: string;
  participants: string[];
  lastMessageAt: Date;
}

export interface ThreadContext {
  mailboxAddress: string;
  secret: string;
  now: Date;
  known: KnownMessage[];
  candidates: Candidate[];
}

export type ThreadDecision =
  | {
      action: 'attach';
      conversationId: number;
      via: 'in-reply-to' | 'references' | 'token';
      needsReview: boolean;
    }
  | { action: 'new'; suggestions: number[] };

const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export function normalizeSubject(subject: string): string {
  return subject
    .replace(/^(\s*(re|fwd?|aw|wg|sv|antw)\s*(\[\d+\])?\s*:)+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function newest(matches: KnownMessage[]) {
  return matches.reduce((a, b) => (b.lastMessageAt > a.lastMessageAt ? b : a));
}

export function decideThread(email: ParsedEmail, context: ThreadContext): ThreadDecision {
  // 1 and 2: the headers name a message we have.
  for (const [via, ids] of [
    ['in-reply-to', email.inReplyTo],
    ['references', email.references],
  ] as const) {
    const matches = context.known.filter((m) => ids.includes(m.rfcMessageId));
    if (matches.length > 0) {
      const needsReview = new Set(matches.map((m) => m.conversationId)).size > 1;
      return { action: 'attach', conversationId: newest(matches).conversationId, via, needsReview };
    }
  }

  // 3: a signed reply address.
  for (const address of [...email.to, ...email.cc, ...email.deliveredTo]) {
    const id = verifyReplyAddress(address, context.mailboxAddress, context.secret);
    if (id !== null) {
      return { action: 'attach', conversationId: id, via: 'token', needsReview: false };
    }
  }

  // 4 and 5: a new conversation, with anything that looks related as a suggestion.
  const subject = normalizeSubject(email.subject);
  const suggestions = context.candidates
    .filter(
      (c) =>
        subject !== '' &&
        email.from !== null &&
        normalizeSubject(c.subject) === subject &&
        c.participants.some((p) => p.toLowerCase() === email.from) &&
        context.now.getTime() - c.lastMessageAt.getTime() <= WINDOW_MS,
    )
    .map((c) => c.conversationId);
  return { action: 'new', suggestions };
}
