import { type DraftRequest, Rejected } from '@tilde/core';
import type { Storage } from '@tilde/storage';
import { and, asc, eq, ne } from 'drizzle-orm';
import { strings } from '@tilde/shared/strings';
import type { Executor } from './client';
import { lockLive } from './conversations';
import { replyRecipients } from './recipients';
import { queueReply } from './replies';
import { conversations, customers, events, messages } from './schema';
import { sentToCustomer } from './sent';

/** The most of a conversation a drafter is shown. */
const MESSAGES = 50;
const LENGTH = 100_000;

export async function draftRequest(db: Executor, conversationId: number): Promise<DraftRequest> {
  const [found] = await db
    .select({
      subject: conversations.subject,
      name: customers.name,
      email: customers.primaryEmail,
    })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(eq(conversations.id, conversationId));
  if (!found) throw new Rejected(strings.errors.conversationNotFound(conversationId), 404);
  const thread = await db
    .select({ direction: messages.direction, text: messages.bodyText, at: messages.createdAt })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        ne(messages.direction, 'note'),
        sentToCustomer,
      ),
    )
    .orderBy(asc(messages.createdAt), asc(messages.id));
  return {
    subject: found.subject,
    customer: { name: found.name, email: found.email },
    messages: thread.slice(-MESSAGES).map(({ direction, text, at }) => ({
      from: direction === 'inbound' ? 'customer' : 'team',
      text: text.slice(0, LENGTH),
      at,
    })),
  };
}

const record = (db: Executor, type: string, conversationId: number, messageId: number) =>
  db.insert(events).values({ type, payload: { conversationId, messageId } });

/**
 * Keeps a suggested reply on a conversation, in place of any earlier one. It is not part of the
 * exchange: nothing is marked unread, moves up the list or changes state because of it.
 */
export function saveSuggestion(db: Executor, conversationId: number, text: string) {
  return db.transaction(async (tx) => {
    const liveId = await lockLive(tx, conversationId);
    await tx
      .delete(messages)
      .where(and(eq(messages.conversationId, liveId), eq(messages.sentStatus, 'draft')));
    const [message] = await tx
      .insert(messages)
      .values({
        conversationId: liveId,
        direction: 'outbound',
        sentStatus: 'draft',
        bodyText: text,
      })
      .returning();
    await record(tx, 'message.drafted', liveId, message!.id);
    return message!;
  });
}

/** Removes a suggestion. Refuses anything else, and one that is already gone. */
async function takeSuggestion(db: Executor, messageId: number) {
  const [message] = await db
    .delete(messages)
    .where(and(eq(messages.id, messageId), eq(messages.sentStatus, 'draft')))
    .returning();
  if (!message) throw new Rejected(strings.errors.noSuggestion, 409);
  return message;
}

export function discardSuggestion(db: Executor, messageId: number) {
  return db.transaction(async (tx) => {
    const { conversationId, id } = await takeSuggestion(tx, messageId);
    await record(tx, 'message.draft_discarded', conversationId, id);
  });
}

/**
 * A person's decision to send a suggestion, as it is or reworded. It goes out as their reply, to
 * everyone a reply would reach, and the suggestion is gone.
 */
export function approveSuggestion(
  db: Executor,
  outbox: { storage: Storage; secretKey: string | undefined },
  { messageId, agentId, text }: { messageId: number; agentId: number; text?: string },
) {
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ conversationId: messages.conversationId })
      .from(messages)
      .where(eq(messages.id, messageId));
    // The conversation before the message, the order everything else locks them in.
    const conversationId = await lockLive(tx, found?.conversationId ?? 0).catch(() => {
      throw new Rejected(strings.errors.noSuggestion, 409);
    });
    const suggestion = await takeSuggestion(tx, messageId);
    const [row] = await tx
      .select({ customer: customers })
      .from(conversations)
      .innerJoin(customers, eq(customers.id, conversations.customerId))
      .where(eq(conversations.id, conversationId));
    const { to, cc } = await replyRecipients(tx, conversationId, row!.customer);
    return queueReply(tx, outbox, {
      conversationId,
      agentId,
      text: text ?? suggestion.bodyText,
      to,
      cc,
    });
  });
}
