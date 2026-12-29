import { Rejected } from '@tilde/core';
import { parseViewFilters, type ViewFilters } from '@tilde/core';
import { and, desc, eq, inArray, isNull, not, notInArray, or, sql } from 'drizzle-orm';
import { strings } from '@tilde/shared/strings';
import type { Executor } from './client';
import { unreadConversationIds } from './conversations';
import {
  agents,
  conversationAssignees,
  conversations,
  conversationTags,
  customers,
  messages,
  tags,
  views,
} from './schema';
import { sentToCustomer } from './sent';
import { matching } from './search';

/** Matches the list indexes. */
const activity = sql`coalesce(${conversations.lastMessageAt}, ${conversations.createdAt})`;
const COUNT_CAP = 1000;

/** Whether anyone, or one agent, is assigned. */
const assigned = (agentId?: number) => sql`exists (select 1 from ${conversationAssignees}
  where ${conversationAssignees.conversationId} = ${conversations.id}
  ${agentId === undefined ? sql`` : sql`and ${conversationAssignees.agentId} = ${agentId}`})`;

// Postgres sends these as text, being 64-bit.
const assigneeIds = sql<number[]>`array(select ${conversationAssignees.agentId}
  from ${conversationAssignees}
  where ${conversationAssignees.conversationId} = ${conversations.id}
  order by ${conversationAssignees.agentId})`.mapWith((ids: string[]) => ids.map(Number));

const assigneeNames = sql<string[]>`array(select ${agents.name} from ${conversationAssignees}
  join ${agents} on ${agents.id} = ${conversationAssignees.agentId}
  where ${conversationAssignees.conversationId} = ${conversations.id}
  order by ${agents.id})`;

/** Mail that reached, or is on its way to, the other side. */
const exchanged = sql`${messages.conversationId} = ${conversations.id}
  and ${messages.direction} <> 'note' and ${messages.sentStatus} is distinct from 'failed'
  and ${sentToCustomer}`;

/**
 * Where the exchange stands: `new` until someone replies, then `waiting` on the customer,
 * or `replied` once they have answered.
 */
export const stage = sql<'new' | 'waiting' | 'replied'>`case
  when not exists (select 1 from ${messages}
    where ${exchanged} and ${messages.direction} = 'outbound') then 'new'
  when (select ${messages.direction} from ${messages} where ${exchanged}
    order by ${messages.createdAt} desc, ${messages.id} desc limit 1) = 'inbound' then 'replied'
  else 'waiting' end`;

function where(filters: ViewFilters, agentId: number) {
  const { status, assignee, teamId, mailboxId, customerId, channel, language } = filters;
  return and(
    isNull(conversations.mergedIntoId),
    status && inArray(conversations.status, status),
    assignee === 'none' ? not(assigned()) : undefined,
    assignee === 'me' ? assigned(agentId) : undefined,
    // Someone has it, and it is not the person looking.
    assignee === 'others' ? and(assigned(), not(assigned(agentId))) : undefined,
    typeof assignee === 'number' ? assigned(assignee) : undefined,
    teamId ? eq(conversations.teamId, teamId) : undefined,
    mailboxId ? eq(conversations.mailboxId, mailboxId) : undefined,
    customerId ? eq(conversations.customerId, customerId) : undefined,
    channel ? eq(conversations.channel, channel) : undefined,
    language ? eq(conversations.language, language) : undefined,
    ...(filters.tags ?? []).map(
      (name) => sql`exists (select 1 from ${conversationTags}
        join ${tags} on ${tags.id} = ${conversationTags.tagId}
        where ${conversationTags.conversationId} = ${conversations.id} and ${tags.name} = ${name})`,
    ),
  );
}

/** One card in the list, for each conversation matching `condition`, newest first. */
async function cards(
  db: Executor,
  agentId: number,
  condition: ReturnType<typeof and>,
  limit: number,
) {
  const rows = await db
    .select({
      id: conversations.id,
      subject: conversations.subject,
      status: conversations.status,
      stage,
      needsReview: conversations.needsReview,
      assigneeIds,
      assigneeNames,
      customerName: customers.name,
      customerEmail: customers.primaryEmail,
      // As text, because a JavaScript date would lose the microseconds a cursor needs.
      activity: sql<string>`${activity}::text`,
    })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(condition)
    .orderBy(desc(activity), desc(conversations.id))
    .limit(limit);
  const unread = new Set(
    await unreadConversationIds(
      db,
      agentId,
      rows.map((row) => row.id),
    ),
  );
  return rows.map((row) => ({ ...row, unread: unread.has(row.id) }));
}

interface PageOptions {
  agentId: number;
  limit?: number;
  cursor?: string;
}

async function paged(
  db: Executor,
  condition: ReturnType<typeof and>,
  { agentId, limit = 50, cursor }: PageOptions,
) {
  let after;
  if (cursor) {
    const [at, id] = cursor.split('|');
    if (!at || Number.isNaN(Date.parse(at)) || !Number.isSafeInteger(Number(id))) {
      throw new Rejected(strings.errors.invalidCursor, 400);
    }
    after = sql`(${activity}, ${conversations.id}) < (${at}::timestamptz, ${Number(id)})`;
  }
  const size = Math.min(Math.max(limit, 1), 200);
  const wanted = and(condition, after);
  // Picking the page first lets Postgres see how few cards have details to look up.
  const page = db
    .select({ id: conversations.id })
    .from(conversations)
    .where(wanted)
    .orderBy(desc(activity), desc(conversations.id))
    .limit(size + 1);
  const found = await cards(db, agentId, inArray(conversations.id, page), size + 1);
  const items = found.slice(0, size);
  const last = items.at(-1);
  return { items, nextCursor: found.length > size ? `${last!.activity}|${last!.id}` : null };
}

export function queryView(db: Executor, filters: ViewFilters, options: PageOptions) {
  return paged(db, where(filters, options.agentId), options);
}

/** Counting stops at 1000, so that a huge view costs no more than a busy one. */
export async function countView(db: Executor, filters: ViewFilters, agentId: number) {
  const matches = db
    .select({ one: sql`1`.as('one') })
    .from(conversations)
    .where(where(filters, agentId))
    .limit(COUNT_CAP)
    .as('matches');
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(matches);
  return { count: row!.count, capped: row!.count === COUNT_CAP };
}

/** Finds words in subjects, messages, notes and people. Spam and trash are left out. */
export function searchConversations(
  db: Executor,
  query: string,
  options: PageOptions,
  filters: ViewFilters = {},
) {
  return paged(
    db,
    and(
      where(filters, options.agentId),
      // Unless asked for by status.
      filters.status ? undefined : notInArray(conversations.status, ['spam', 'trash']),
      matching(query.slice(0, 500)),
    ),
    options,
  );
}

/** A null owner shares the view with everyone. */
export async function createView(
  db: Executor,
  view: { name: string; filters: unknown; ownerId: number | null },
) {
  const [created] = await db
    .insert(views)
    .values({ ...view, filters: parseViewFilters(view.filters) })
    .returning();
  return created!;
}

/** The shared views and the agent's own. */
export function listViews(db: Executor, agentId: number) {
  return db
    .select()
    .from(views)
    .where(or(isNull(views.ownerId), eq(views.ownerId, agentId)))
    .orderBy(views.id);
}
