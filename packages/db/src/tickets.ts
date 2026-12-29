import { Rejected } from '@tilde/core';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { strings } from '@tilde/shared/strings';
import type { Executor } from './client';
import { lockLive } from './conversations';
import {
  conversationAssignees,
  conversationReads,
  conversations,
  events,
  messages,
  participants,
} from './schema';
import { sentToCustomer } from './sent';
import { changeStatus } from './status';

/** The ids of everyone assigned, lowest first. */
export async function assigneesOf(db: Executor, conversationId: number) {
  const rows = await db
    .select({ id: conversationAssignees.agentId })
    .from(conversationAssignees)
    .where(eq(conversationAssignees.conversationId, conversationId))
    .orderBy(asc(conversationAssignees.agentId));
  return rows.map((row) => row.id);
}

export interface Assignment {
  /** Replaces everyone with this one agent. Null clears. */
  assigneeId?: number | null;
  /** Replaces everyone with these. */
  all?: number[];
  add?: number;
  remove?: number;
  teamId?: number | null;
  /** Whoever makes the change. Null or left out for a rule. */
  by?: number | null;
}

/**
 * Changes who works on a conversation, its team, or both. A field left out stays as it is.
 * Records an event only when something changed.
 */
export function assignConversation(
  db: Executor,
  conversationId: number,
  { assigneeId, all, add, remove, teamId, by = null }: Assignment,
) {
  return db.transaction(async (tx) => {
    // The lock makes adding and removing safe when two people do it at once.
    const id = await lockLive(tx, conversationId);
    const [before] = await tx.select().from(conversations).where(eq(conversations.id, id));
    const previous = await assigneesOf(tx, id);
    let next = previous;
    if (assigneeId !== undefined) next = assigneeId === null ? [] : [assigneeId];
    if (all !== undefined) next = [...new Set(all)].sort((a, b) => a - b);
    if (add !== undefined && !next.includes(add)) next = [...next, add].sort((a, b) => a - b);
    if (remove !== undefined) next = next.filter((agent) => agent !== remove);
    const team = teamId === undefined ? before!.teamId : teamId;
    if (next.join() === previous.join() && team === before!.teamId) {
      return { ...before!, assigneeIds: previous };
    }

    await tx.delete(conversationAssignees).where(eq(conversationAssignees.conversationId, id));
    if (next.length > 0) {
      await tx
        .insert(conversationAssignees)
        .values(next.map((agentId) => ({ conversationId: id, agentId })));
    }
    const [after] = await tx
      .update(conversations)
      .set({ teamId: team, updatedAt: sql`now()` })
      .where(eq(conversations.id, id))
      .returning();
    await tx.insert(events).values({
      type: 'conversation.assigned',
      payload: {
        conversationId: id,
        assigneeIds: next,
        teamId: team,
        previousAssigneeIds: previous,
        previousTeamId: before!.teamId,
        byAgentId: by,
      },
    });
    return { ...after!, assigneeIds: next };
  });
}

export async function snoozeConversation(
  db: Executor,
  conversationId: number,
  until: Date,
  now = new Date(),
) {
  // Written this way round so that an invalid date is refused too.
  if (!(until.getTime() > now.getTime())) throw new Rejected(strings.errors.snoozeInPast, 400);
  return changeStatus(db, conversationId, { type: 'snooze', until });
}

/**
 * Reopens every snoozed conversation that is due and returns their ids. Rows another
 * caller is working on are skipped, so several workers can run this at once.
 */
export async function wakeDueConversations(db: Executor, now = new Date(), batchSize = 100) {
  const woken: number[] = [];
  let batch: number[];
  do {
    batch = await db.transaction(async (tx) => {
      const due = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.status, 'snoozed'), lte(conversations.snoozedUntil, now)))
        .orderBy(asc(conversations.id))
        .limit(batchSize)
        .for('update', { skipLocked: true });
      for (const { id } of due) await changeStatus(tx, id, { type: 'wake' });
      return due.map((row) => row.id);
    });
    woken.push(...batch);
  } while (batch.length === batchSize);
  return woken;
}

/**
 * Moves the chosen messages into a new conversation. Message-IDs and attachments go with
 * them. Participants are copied, because they are not recorded per message.
 */
export function splitConversation(
  db: Executor,
  conversationId: number,
  messageIds: number[],
  { subject }: { subject?: string } = {},
) {
  const chosen = [...new Set(messageIds)];
  if (chosen.length === 0) throw new Rejected(strings.errors.nothingToSplit, 400);

  return db.transaction(async (tx) => {
    const sourceId = await lockLive(tx, conversationId);
    const [source] = await tx.select().from(conversations).where(eq(conversations.id, sourceId));
    const thread = await tx
      .select({ id: messages.id, authorCustomerId: messages.authorCustomerId })
      .from(messages)
      // A suggestion stays where it was made.
      .where(and(eq(messages.conversationId, sourceId), sentToCustomer))
      .orderBy(asc(messages.createdAt), asc(messages.id));
    const moving = thread.filter((message) => chosen.includes(message.id));
    if (moving.length !== chosen.length) {
      throw new Rejected(strings.errors.notAllInConversation(sourceId));
    }
    if (moving.length === thread.length) throw new Rejected(strings.errors.splitEverything);

    const [created] = await tx
      .insert(conversations)
      .values({
        subject: subject ?? source!.subject,
        status: source!.status === 'spam' || source!.status === 'trash' ? source!.status : 'open',
        teamId: source!.teamId,
        mailboxId: source!.mailboxId,
        // Whoever wrote the first customer message being moved.
        customerId: moving.find((m) => m.authorCustomerId)?.authorCustomerId ?? source!.customerId,
        channel: source!.channel,
        language: source!.language,
      })
      .returning();
    const newId = created!.id;

    // message_ids follows through its cascading foreign key.
    await tx.update(messages).set({ conversationId: newId }).where(inArray(messages.id, chosen));
    await tx.execute(sql`
      insert into ${conversationAssignees} (conversation_id, agent_id)
      select ${newId}, agent_id from ${conversationAssignees}
      where conversation_id = ${sourceId}`);
    await tx.execute(sql`
      insert into ${participants} (conversation_id, address, role)
      select ${newId}, address, role from ${participants}
      where conversation_id = ${sourceId}`);
    // Messages keep their ids, so the same markers leave read and unread exactly as before.
    await tx.execute(sql`
      insert into ${conversationReads} (agent_id, conversation_id, last_read_message_id)
      select agent_id, ${newId}, last_read_message_id from ${conversationReads}
      where conversation_id = ${sourceId}`);

    const touched = await tx
      .update(conversations)
      .set({
        lastMessageAt: sql`(select max(m.created_at) from ${messages} as m
          where m.conversation_id = ${conversations}.id)`,
        updatedAt: sql`now()`,
      })
      .where(inArray(conversations.id, [sourceId, newId]))
      .returning();
    await tx.insert(events).values({
      type: 'conversation.split',
      payload: { conversationId: sourceId, newConversationId: newId, messageIds: chosen },
    });
    return touched.find((row) => row.id === newId)!;
  });
}
