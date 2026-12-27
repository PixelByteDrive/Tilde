import { randomUUID } from 'node:crypto';
import { replyAddress } from './token';

const MAX_REFERENCES = 20;

/** Headers for a reply. `chain` is every Message-ID in the thread, oldest first. */
export function replyHeaders(options: {
  mailboxAddress: string;
  conversationId: number;
  secret: string;
  chain: string[];
}) {
  const { mailboxAddress, conversationId, secret, chain } = options;
  const domain = mailboxAddress.slice(mailboxAddress.lastIndexOf('@') + 1);
  return {
    /** Store this before sending, so the customer's answer can be matched to it. */
    messageId: `<${randomUUID()}@${domain}>`,
    inReplyTo: chain.at(-1),
    // Keep the root and the most recent ids: clients thread on either end.
    references:
      chain.length <= MAX_REFERENCES ? chain : [chain[0]!, ...chain.slice(1 - MAX_REFERENCES)],
    replyTo: replyAddress(mailboxAddress, conversationId, secret),
  };
}
