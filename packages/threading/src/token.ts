import { createHmac, timingSafeEqual } from 'node:crypto';

function sign(conversationId: number, secret: string): string {
  if (!secret) throw new Error('A threading secret is required');
  return createHmac('sha256', secret).update(String(conversationId)).digest('hex').slice(0, 16);
}

function split(address: string) {
  const at = address.lastIndexOf('@');
  return [address.slice(0, at).toLowerCase(), address.slice(at + 1).toLowerCase()] as const;
}

/** The Reply-To for a conversation: `support+t-<id>-<hmac>@domain`. */
export function replyAddress(mailbox: string, conversationId: number, secret: string): string {
  const [local, domain] = split(mailbox);
  const tagged = `${local}+t-${conversationId}-${sign(conversationId, secret)}`;
  // Longer local parts are rejected by mail servers, so go without the token.
  return tagged.length > 64 ? mailbox : `${tagged}@${domain}`;
}

/** The id and signature of an address in the form of this mailbox's reply addresses. */
function parseReplyAddress(address: string, mailbox: string) {
  const [local, domain] = split(address);
  const [mailboxLocal, mailboxDomain] = split(mailbox);
  if (domain !== mailboxDomain || !local.startsWith(`${mailboxLocal}+t-`)) return null;
  return /^(\d{1,15})-([0-9a-f]{16})$/.exec(local.slice(mailboxLocal.length + 3));
}

/**
 * Whether mail to the address comes back to this mailbox. The signature is not checked, so this
 * also knows one made with an earlier key, but says nothing about which conversation it is for.
 */
export const isReplyAddress = (address: string, mailbox: string) =>
  parseReplyAddress(address, mailbox) !== null;

/** The conversation id, if the address is a validly signed one for this mailbox. */
export function verifyReplyAddress(address: string, mailbox: string, secret: string) {
  const match = parseReplyAddress(address, mailbox);
  if (!match) return null;
  const id = Number(match[1]);
  return timingSafeEqual(Buffer.from(match[2]!), Buffer.from(sign(id, secret))) ? id : null;
}

/** Proof, in a header, that Tilde sent an account email to this address. */
export function accountMark(recipient: string, secret: string): string {
  if (!secret) throw new Error('A threading secret is required');
  return createHmac('sha256', secret).update(`account:${recipient.toLowerCase()}`).digest('hex');
}
