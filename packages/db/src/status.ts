import { type StatusEvent, transition } from '@tilde/core';
import { eq, sql } from 'drizzle-orm';
import type { Executor } from './client';
import { lockLive } from './conversations';
import { conversations, events } from './schema';

/**
 * Applies a status event, recording it in the outbox in the same transaction.
 * Pass a transaction to make it part of a larger change.
 */
export function changeStatus(db: Executor, conversationId: number, event: StatusEvent) {
  return db.transaction(async (tx) => {
    const id = await lockLive(tx, conversationId);
    const [before] = await tx.select().from(conversations).where(eq(conversations.id, id));
    const { status, snoozedUntil } = transition(before!.status, event);
    const unchanged =
      status === before!.status && snoozedUntil?.getTime() === before!.snoozedUntil?.getTime();
    if (unchanged || (status === before!.status && event.type === 'inbound')) return before!;

    const [after] = await tx
      .update(conversations)
      .set({ status, snoozedUntil, updatedAt: sql`now()` })
      .where(eq(conversations.id, id))
      .returning();
    await tx.insert(events).values({
      type: 'conversation.status_changed',
      payload: { conversationId: id, from: before!.status, to: status, cause: event.type },
    });
    return after!;
  });
}
