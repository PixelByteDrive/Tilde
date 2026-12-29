import { Rejected } from '@tilde/core';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { strings } from '@tilde/shared/strings';
import type { Db, Executor, Tx } from './client';
import { mergeDrafts } from './drafts';
import {
  conversationReads,
  conversations,
  conversationTags,
  events,
  messageIds,
  messages,
  participants,
  tags,
} from './schema';
import { sentToCustomer } from './sent';

type NewMessage = Omit<typeof messages.$inferInsert, 'conversationId'> & { rfcMessageId?: string };
type NewParticipant = Omit<typeof participants.$inferInsert, 'conversationId'>;
type NewConversation = typeof conversations.$inferInsert & { participants?: NewParticipant[] };

export function createConversation(
  db: Executor,
  { participants: people = [], ...values }: NewConversation,
) {
  return db.transaction(async (tx) => {
    const [conversation] = await tx.insert(conversations).values(values).returning();
    if (people.length > 0) {
      await tx
        .insert(participants)
        .values(
          people.map((p) => ({
            ...p,
            address: p.address.toLowerCase(),
            conversationId: conversation!.id,
          })),
        )
        .onConflictDoNothing();
    }
    return conversation!;
  });
}

/** Locks a conversation, following a merge to the conversation that replaced it. */
export async function lockLive(tx: Tx, id: number): Promise<number> {
  const [row] = await tx
    .select({ mergedIntoId: conversations.mergedIntoId })
    .from(conversations)
    .where(eq(conversations.id, id))
    .for('update');
  if (!row) throw new Rejected(strings.errors.conversationNotFound(id), 404);
  return row.mergedIntoId === null ? id : lockLive(tx, row.mergedIntoId);
}

/** A duplicate rfcMessageId throws and stores nothing. */
export function addMessage(
  db: Executor,
  conversationId: number,
  { rfcMessageId, ...values }: NewMessage,
) {
  return db.transaction(async (tx) => {
    const liveId = await lockLive(tx, conversationId);
    const [message] = await tx
      .insert(messages)
      .values({ ...values, conversationId: liveId })
      .returning();
    if (rfcMessageId) {
      await tx
        .insert(messageIds)
        .values({ rfcMessageId, messageId: message!.id, conversationId: liveId });
    }
    await tx
      .update(conversations)
      .set({ lastMessageAt: message!.createdAt, updatedAt: sql`now()` })
      .where(eq(conversations.id, liveId));
    return message!;
  });
}

export async function getConversation(db: Db, id: number) {
  const [conversation] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conversation) return null;
  const [thread, people, tagged] = await Promise.all([
    db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(asc(messages.createdAt), asc(messages.id)),
    db.select().from(participants).where(eq(participants.conversationId, id)),
    db
      .select({ name: tags.name })
      .from(conversationTags)
      .innerJoin(tags, eq(tags.id, conversationTags.tagId))
      .where(eq(conversationTags.conversationId, id))
      .orderBy(asc(tags.name)),
  ]);
  return {
    ...conversation,
    messages: thread,
    participants: people,
    tags: tagged.map((t) => t.name),
  };
}

/**
 * Moves everything from the source into the target. The source stays behind,
 * closed and pointing at the target, so old links and reply tokens still resolve.
 */
export async function mergeConversations(db: Executor, sourceId: number, targetId: number) {
  if (sourceId === targetId) throw new Rejected(strings.errors.selfMerge);
  return db.transaction(async (tx) => {
    // Lock in id order so that two opposite merges cannot deadlock.
    const rows = await tx
      .select()
      .from(conversations)
      .where(inArray(conversations.id, [sourceId, targetId]))
      .orderBy(asc(conversations.id))
      .for('update');
    if (rows.length !== 2) throw new Rejected(strings.errors.someConversationNotFound, 404);
    if (rows.some((row) => row.mergedIntoId !== null)) {
      throw new Rejected(strings.errors.alreadyMerged);
    }

    // Before the messages move: anyone with unread mail in the source must still see it
    // as unread in the target. least() ignores the null from a fully read source.
    await tx.execute(sql`
      update ${conversationReads} as target set last_read_message_id = least(
        target.last_read_message_id,
        (select min(m.id) - 1 from ${messages} as m
          where m.conversation_id = ${sourceId}
            and m.sent_status is distinct from 'draft'
            and m.author_agent_id is distinct from target.agent_id
            and m.id > coalesce(
              (select source.last_read_message_id from ${conversationReads} as source
                where source.conversation_id = ${sourceId}
                  and source.agent_id = target.agent_id), 0)))
      where target.conversation_id = ${targetId}`);
    await tx.delete(conversationReads).where(eq(conversationReads.conversationId, sourceId));

    // message_ids follows through its cascading foreign key.
    await tx
      .update(messages)
      .set({ conversationId: targetId })
      .where(eq(messages.conversationId, sourceId));
    await tx.execute(sql`
      insert into ${participants} (conversation_id, address, role)
      select ${targetId}, address, role from ${participants}
      where conversation_id = ${sourceId}
      on conflict do nothing`);
    await tx.execute(sql`
      insert into ${conversationTags} (conversation_id, tag_id)
      select ${targetId}, tag_id from ${conversationTags}
      where conversation_id = ${sourceId}
      on conflict do nothing`);
    await tx.delete(participants).where(eq(participants.conversationId, sourceId));
    await tx.delete(conversationTags).where(eq(conversationTags.conversationId, sourceId));

    await mergeDrafts(tx, sourceId, targetId);

    // Earlier merges into the source now point straight at the target.
    await tx
      .update(conversations)
      .set({ mergedIntoId: targetId })
      .where(eq(conversations.mergedIntoId, sourceId));
    await tx
      .update(conversations)
      .set({
        mergedIntoId: targetId,
        status: 'closed',
        snoozedUntil: null,
        lastMessageAt: null,
        updatedAt: sql`now()`,
      })
      .where(eq(conversations.id, sourceId));
    await tx
      .update(conversations)
      .set({
        lastMessageAt: sql`(select max(created_at) from ${messages}
          where conversation_id = ${targetId})`,
        updatedAt: sql`now()`,
      })
      .where(eq(conversations.id, targetId));
    await tx
      .insert(events)
      .values({ type: 'conversation.merged', payload: { conversationId: sourceId, targetId } });
  });
}

/**
 * Records that an agent has seen a conversation up to the given message. Anything that
 * arrives afterwards stays unread, and an older tab cannot move the marker backwards.
 */
export function markRead(db: Executor, agentId: number, conversationId: number, messageId: number) {
  return db.transaction(async (tx) => {
    const liveId = await lockLive(tx, conversationId);
    const [message] = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.conversationId, liveId)));
    if (!message) throw new Rejected(strings.errors.messageNotInConversation(messageId, liveId));
    await tx
      .insert(conversationReads)
      .values({ agentId, conversationId: liveId, lastReadMessageId: messageId })
      .onConflictDoUpdate({
        target: [conversationReads.agentId, conversationReads.conversationId],
        set: {
          lastReadMessageId: sql`greatest(${conversationReads.lastReadMessageId}, ${messageId})`,
        },
      });
  });
}

/** The last message someone else wrote, or null for a conversation that is all your own. */
async function lastFromOthers(tx: Tx, agentId: number, conversationId: number) {
  const [row] = await tx
    .select({ id: sql<number | null>`max(${messages.id})`.mapWith(Number) })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        sql`${messages.authorAgentId} is distinct from ${agentId}`,
        sentToCustomer,
      ),
    );
  return row!.id || null;
}

/** Moves an agent's marker back to before the last message someone else wrote. */
export function markUnread(db: Executor, agentId: number, conversationId: number) {
  return db.transaction(async (tx) => {
    const liveId = await lockLive(tx, conversationId);
    const last = await lastFromOthers(tx, agentId, liveId);
    if (last === null) throw new Rejected(strings.errors.nothingToRead);
    // Without a marker it is unread already.
    await tx
      .update(conversationReads)
      .set({ lastReadMessageId: sql`least(${conversationReads.lastReadMessageId}, ${last - 1})` })
      .where(
        and(eq(conversationReads.agentId, agentId), eq(conversationReads.conversationId, liveId)),
      );
  });
}

/** Of the given conversations, those with a message this agent has neither written nor read. */
export async function unreadConversationIds(db: Executor, agentId: number, ids: number[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .selectDistinct({ id: messages.conversationId })
    .from(messages)
    .leftJoin(
      conversationReads,
      and(
        eq(conversationReads.conversationId, messages.conversationId),
        eq(conversationReads.agentId, agentId),
      ),
    )
    .where(
      and(
        inArray(messages.conversationId, ids),
        sql`${messages.authorAgentId} is distinct from ${agentId}`,
        sentToCustomer,
        sql`${messages.id} > coalesce(${conversationReads.lastReadMessageId}, 0)`,
      ),
    )
    .orderBy(asc(messages.conversationId));
  return rows.map((row) => row.id);
}
