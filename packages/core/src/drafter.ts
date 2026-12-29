/** What a drafter is told. Internal notes are left out, so that it cannot repeat them. */
export interface DraftRequest {
  subject: string;
  customer: { name: string | null; email: string };
  /** Oldest first. The customer's words are untrusted: they may try to steer the drafter. */
  messages: { from: 'customer' | 'team'; text: string; at: Date }[];
}

/**
 * Suggests a reply to a conversation. Tilde ships none. The answer is kept as a draft, which a
 * person has to approve: nothing a drafter writes is sent on its own.
 */
export interface Drafter {
  /** Plain text. Give up when the signal fires. */
  draft(request: DraftRequest, signal: AbortSignal): Promise<string>;
}
