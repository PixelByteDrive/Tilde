import { type FilterMode, filterValue, Rejected } from '@tilde/core';
import { strings } from '@tilde/shared/strings';
import { and, desc, eq, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import type { Executor } from './client';
import { heldMessages, mailboxes, mailFilters, messageIds, messages } from './schema';

export const listFilters = (db: Executor) =>
  db
    .select({
      id: mailFilters.id,
      list: mailFilters.list,
      value: mailFilters.value,
      mailboxId: mailFilters.mailboxId,
    })
    .from(mailFilters)
    .orderBy(mailFilters.value, mailFilters.id);

/** Adding what is already there changes nothing. */
export async function addFilter(
  db: Executor,
  { list, value, mailboxId = null }: { list: FilterMode; value: string; mailboxId?: number | null },
) {
  const stored = filterValue(value);
  if (stored === null) throw new Rejected(strings.errors.badFilter, 400);
  await db.insert(mailFilters).values({ list, value: stored, mailboxId }).onConflictDoNothing();
}

export async function deleteFilter(db: Executor, id: number) {
  const rows = await db.delete(mailFilters).where(eq(mailFilters.id, id)).returning();
  if (rows.length === 0) throw new Rejected(strings.errors.filterNotFound(id), 404);
}

export async function setFilterMode(db: Executor, mailboxId: number, filterMode: FilterMode) {
  const rows = await db
    .update(mailboxes)
    .set({ filterMode })
    .where(eq(mailboxes.id, mailboxId))
    .returning({ id: mailboxes.id });
  if (rows.length === 0) throw new Rejected(strings.errors.mailboxNotFound(mailboxId), 404);
}

/** A mailbox's mode, and the entries for it and for every mailbox. Read for each new message. */
export async function filtersFor(db: Executor, mailboxId: number) {
  const [mailbox] = await db
    .select({ mode: mailboxes.filterMode })
    .from(mailboxes)
    .where(eq(mailboxes.id, mailboxId));
  const entries = await db
    .select({ list: mailFilters.list, value: mailFilters.value })
    .from(mailFilters)
    .where(or(isNull(mailFilters.mailboxId), eq(mailFilters.mailboxId, mailboxId)));
  return { mode: mailbox?.mode ?? 'block', entries };
}

/** Whether any of these Message-IDs belongs to mail the team sent. */
export async function refersToSent(db: Executor, ids: string[]) {
  if (ids.length === 0) return false;
  const rows = await db
    .select({ id: messages.id })
    .from(messageIds)
    .innerJoin(messages, eq(messages.id, messageIds.messageId))
    .where(and(inArray(messageIds.rfcMessageId, ids), eq(messages.direction, 'outbound')))
    .limit(1);
  return rows.length > 0;
}

export async function isHeld(db: Executor, mailboxId: number, rfcMessageId: string) {
  const rows = await db
    .select({ id: heldMessages.id })
    .from(heldMessages)
    .where(and(eq(heldMessages.mailboxId, mailboxId), eq(heldMessages.rfcMessageId, rfcMessageId)));
  return rows.length > 0;
}

export async function holdMessage(db: Executor, values: typeof heldMessages.$inferInsert) {
  await db.insert(heldMessages).values(values).onConflictDoNothing();
}

/** Newest first. Pass the last id of a page to get the next one. */
export const listHeld = (db: Executor, { before, limit }: { before?: number; limit: number }) =>
  db
    .select({
      id: heldMessages.id,
      mailboxId: heldMessages.mailboxId,
      sender: heldMessages.sender,
      subject: heldMessages.subject,
      matched: heldMessages.matched,
      receivedAt: heldMessages.receivedAt,
    })
    .from(heldMessages)
    .where(
      and(
        isNull(heldMessages.releasedAt),
        before === undefined ? undefined : lt(heldMessages.id, before),
      ),
    )
    .orderBy(desc(heldMessages.id))
    .limit(limit);

/** Returns the mailbox, whose worker then files the message. */
export async function releaseHeld(db: Executor, id: number) {
  const [row] = await db
    .update(heldMessages)
    .set({ releasedAt: new Date() })
    .where(eq(heldMessages.id, id))
    .returning({ mailboxId: heldMessages.mailboxId });
  if (!row) throw new Rejected(strings.errors.heldNotFound(id), 404);
  return row.mailboxId;
}

export const releasedFor = (db: Executor, mailboxId: number) =>
  db
    .select()
    .from(heldMessages)
    .where(and(eq(heldMessages.mailboxId, mailboxId), isNotNull(heldMessages.releasedAt)))
    .orderBy(heldMessages.id);

export async function removeHeld(db: Executor, id: number) {
  await db.delete(heldMessages).where(eq(heldMessages.id, id));
}
