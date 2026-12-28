import { isAddress } from '@tilde/shared/addresses';
import { isReplyAddress } from '@tilde/threading';
import { and, asc, desc, eq, max } from 'drizzle-orm';
import type { Executor } from './client';
import { customerIdentities, customers, mailboxes, messages, participants } from './schema';

/** Tells whether an address, in lowercase, reaches one of our own mailboxes. */
export async function ownAddresses(db: Executor) {
  const own = await db.select({ address: mailboxes.address }).from(mailboxes);
  return (address: string) =>
    own.some((box) => box.address === address || isReplyAddress(address, box.address));
}

const isMachine = (address: string) => /^(mailer-daemon|postmaster)@/.test(address);

/**
 * Who a reply goes to unless someone chooses otherwise: whoever wrote last, with everyone else
 * on the ticket on Cc. Bcc recipients are never among them, because they are not participants.
 */
export async function replyRecipients(
  db: Executor,
  conversationId: number,
  customer: { id: number; primaryEmail: string },
) {
  const [isOurs, writers, people] = await Promise.all([
    ownAddresses(db),
    db
      .select({ id: customers.id, primaryEmail: customers.primaryEmail })
      .from(messages)
      .innerJoin(customers, eq(customers.id, messages.authorCustomerId))
      .where(and(eq(messages.conversationId, conversationId), eq(messages.direction, 'inbound')))
      .groupBy(customers.id)
      .orderBy(desc(max(messages.createdAt)), desc(max(messages.id))),
    db
      .selectDistinct({ address: participants.address })
      .from(participants)
      .where(eq(participants.conversationId, conversationId))
      .orderBy(asc(participants.address)),
  ]);
  const reachable = (address: string) =>
    isAddress(address) && !isMachine(address) && !isOurs(address);
  const writer = [...writers, customer].find((person) => reachable(person.primaryEmail));

  // The writer's other addresses would only bring them a second copy.
  const aliases = writer
    ? await db
        .select({ email: customerIdentities.email })
        .from(customerIdentities)
        .where(eq(customerIdentities.customerId, writer.id))
    : [];
  const writing = [writer?.primaryEmail, ...aliases.map((alias) => alias.email)];
  return {
    to: writer ? [writer.primaryEmail] : [],
    cc: people.map((p) => p.address).filter((a) => reachable(a) && !writing.includes(a)),
  };
}
