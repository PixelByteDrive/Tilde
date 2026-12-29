import { type Action, type ConversationStatus, mustAllow, Rejected } from '@tilde/core';
import type { BulkResult, BulkUndo, TicketState } from '@tilde/shared';
import type { Permission } from '@tilde/shared/permissions';
import { strings } from '@tilde/shared/strings';
import { and, asc, eq, max } from 'drizzle-orm';
import { type ActionContext, runActions } from './actions';
import type { Db, Tx } from './client';
import { lockLive, markRead, markUnread } from './conversations';
import {
  conversationReads,
  conversations,
  conversationTags,
  messages,
  tags as tagTable,
} from './schema';
import { changeStatus } from './status';
import { assignConversation, assigneesOf } from './tickets';

export type { BulkResult, BulkUndo, TicketState };

/** `read` is for the person who asks alone. */
export type BulkChange = { actions: Action[] } | { read: boolean };

type Full = Required<TicketState>;
const PARTS = ['status', 'assigneeIds', 'tags', 'read'] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function stateOf(tx: Tx, id: number, agentId: number | null): Promise<Full> {
  const [row] = await tx.select().from(conversations).where(eq(conversations.id, id));
  const tagged = await tx
    .select({ name: tagTable.name })
    .from(conversationTags)
    .innerJoin(tagTable, eq(tagTable.id, conversationTags.tagId))
    .where(eq(conversationTags.conversationId, id))
    .orderBy(asc(tagTable.name));
  const [marker] = await tx
    .select({ last: conversationReads.lastReadMessageId })
    .from(conversationReads)
    .where(
      and(eq(conversationReads.conversationId, id), eq(conversationReads.agentId, agentId ?? 0)),
    );
  return {
    status: { is: row!.status, snoozedUntil: row!.snoozedUntil?.toISOString() ?? null },
    assigneeIds: await assigneesOf(tx, id),
    tags: tagged.map((tag) => tag.name),
    read: marker?.last ?? null,
  };
}

/** Only the parts that differ. */
function difference(id: number, before: Full, now: Full): BulkUndo | undefined {
  const parts = PARTS.filter((part) => !same(before[part], now[part]));
  if (parts.length === 0) return undefined;
  const only = (state: Full) => Object.fromEntries(parts.map((part) => [part, state[part]]));
  return { id, now: only(now), before: only(before) };
}

/** Locks a ticket someone chose. One that was merged away is not theirs to follow unseen. */
async function lockChosen(tx: Tx, id: number) {
  if ((await lockLive(tx, id)) !== id) throw new Rejected(strings.errors.wasMerged);
}

/** Does the work on each ticket in a transaction of its own, so that one cannot stop the rest. */
async function each<T extends { id: number }>(
  db: Db,
  items: T[],
  report: (error: Error) => void,
  work: (tx: Tx, item: T) => Promise<BulkUndo | undefined>,
) {
  const results: BulkResult[] = [];
  for (const item of items) {
    const { id } = item;
    try {
      const undo = await db.transaction(async (tx) => {
        await lockChosen(tx, id);
        return work(tx, item);
      });
      results.push(undo ? { id, ok: true, undo } : { id, ok: true });
    } catch (error) {
      const { code } = ((error as Error).cause ?? {}) as { code?: string };
      let reason: string = strings.errors.internal;
      if (error instanceof Rejected) reason = error.message;
      else if (code === '23503') reason = strings.errors.unknownReference;
      else report(error as Error);
      results.push({ id, ok: false, error: reason });
    }
  }
  return results;
}

async function setRead(tx: Tx, agentId: number, id: number, read: boolean) {
  if (!read) return markUnread(tx, agentId, id);
  const [row] = await tx
    .select({ last: max(messages.id) })
    .from(messages)
    .where(eq(messages.conversationId, id));
  if (row!.last) await markRead(tx, agentId, id, row!.last);
}

/** Makes one change to many tickets, and says of each how it went and how to undo it. */
export function changeMany(
  db: Db,
  context: ActionContext,
  ids: number[],
  change: BulkChange,
  report: (error: Error) => void = () => {},
) {
  const items = [...new Set(ids)].map((id) => ({ id }));
  const { agentId } = context;
  return each(db, items, report, async (tx, { id }) => {
    const before = await stateOf(tx, id, agentId);
    if ('actions' in change) await runActions(tx, context, id, change.actions);
    else if (agentId !== null) await setRead(tx, agentId, id, change.read);
    return difference(id, before, await stateOf(tx, id, agentId));
  });
}

/** Moves a ticket to a status by the steps that lead there. */
async function moveTo(tx: Tx, id: number, from: ConversationStatus, to: Full['status']) {
  const until = to.snoozedUntil === null ? null : new Date(to.snoozedUntil);
  // Its time came in the meantime.
  const target = until && until.getTime() <= Date.now() ? 'open' : to.is;
  let status = from;
  if (status === 'spam' || status === 'trash') {
    await changeStatus(tx, id, { type: 'restore' });
    status = 'open';
  }
  if (target === 'snoozed') {
    if (status === 'closed') await changeStatus(tx, id, { type: 'reopen' });
    await changeStatus(tx, id, { type: 'snooze', until: until! });
  } else if (target !== status) {
    const type = target === 'open' ? 'reopen' : target === 'closed' ? 'close' : target;
    await changeStatus(tx, id, { type });
  }
}

/**
 * Undoing is held to the same permissions as doing. What to go back to comes from the caller, so
 * it could be a state the ticket was never in.
 */
function mustAllowUndo(
  permissions: ReadonlySet<Permission>,
  current: Full,
  { status, assigneeIds }: TicketState,
) {
  if (status) {
    const away = (is: ConversationStatus) => is === 'spam' || is === 'trash';
    const discards = away(current.status.is) || away(status.is);
    if (discards) mustAllow(permissions, 'tickets.discard');
    // Out of spam and into anything but open is a second step.
    if (!discards || (!away(status.is) && status.is !== 'open')) {
      mustAllow(permissions, 'tickets.status');
    }
  }
  if (assigneeIds) mustAllow(permissions, 'tickets.assign');
}

/** Puts tickets back as they were before a change, where they are still how it left them. */
export function undoMany(
  db: Db,
  context: ActionContext,
  changes: BulkUndo[],
  report: (error: Error) => void = () => {},
) {
  const { agentId } = context;
  return each(db, changes, report, async (tx, { id, now, before }) => {
    const current = await stateOf(tx, id, agentId);
    for (const part of PARTS) {
      if (now[part] !== undefined && !same(now[part], current[part])) {
        throw new Rejected(strings.errors.changedSince);
      }
    }
    mustAllowUndo(context.permissions, current, before);
    if (before.status) await moveTo(tx, id, current.status.is, before.status);
    if (before.assigneeIds) {
      await assignConversation(tx, id, { all: before.assigneeIds, by: agentId });
    }
    if (before.tags) {
      const { tags } = before;
      const removed = current.tags.filter((tag) => !tags.includes(tag));
      const added = tags.filter((tag) => !current.tags.includes(tag));
      await runActions(tx, context, id, [
        ...removed.map((tag) => ({ type: 'remove_tag', tag }) as const),
        ...added.map((tag) => ({ type: 'add_tag', tag }) as const),
      ]);
    }
    if (before.read !== undefined && agentId !== null)
      await setMarker(tx, agentId, id, before.read);
    return undefined;
  });
}

async function setMarker(tx: Tx, agentId: number, conversationId: number, read: number | null) {
  await tx
    .delete(conversationReads)
    .where(
      and(
        eq(conversationReads.agentId, agentId),
        eq(conversationReads.conversationId, conversationId),
      ),
    );
  if (read === null) return;
  await tx.insert(conversationReads).values({ agentId, conversationId, lastReadMessageId: read });
}
