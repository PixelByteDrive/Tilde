import { Rejected } from '@tilde/core';
import { and, asc, desc, eq, gt, ilike, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { strings } from '@tilde/shared/strings';
import type { Executor } from './client';
import {
  agents,
  attachments,
  conversations,
  conversationTags,
  customers,
  events,
  mailboxes,
  messages,
  participants,
  roles,
  tags,
  teams,
  views,
} from './schema';
import { UNSET_PASSWORD } from './auth';
import { replyRecipients } from './recipients';
import { assigneesOf } from './tickets';
import { stage } from './views';

/** A page of rows ordered by id, given one row more than asked for. */
function page<T extends { id: number }>(rows: T[], size: number) {
  const items = rows.slice(0, size);
  return { items, nextCursor: rows.length > size ? String(items.at(-1)!.id) : null };
}

export async function conversationDetail(db: Executor, id: number) {
  const [row] = await db
    .select({ conversation: conversations, stage })
    .from(conversations)
    .where(eq(conversations.id, id));
  const conversation = row?.conversation;
  if (!conversation) throw new Rejected(strings.errors.conversationNotFound(id), 404);
  const [customer] = await db
    .select()
    .from(customers)
    .where(eq(customers.id, conversation.customerId));
  const [assigneeIds, replyTo, people, tagged] = await Promise.all([
    assigneesOf(db, id),
    replyRecipients(db, id, customer!),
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
    stage: row!.stage,
    assigneeIds,
    customer: customer!,
    participants: people.map(({ address, role }) => ({ address, role })),
    replyTo,
    tags: tagged.map((t) => t.name),
  };
}

/** Oldest first. Storage keys stay on the server. */
export async function listMessages(
  db: Executor,
  conversationId: number,
  { after = 0, limit }: { after?: number; limit: number },
) {
  const rows = await db
    .select({
      id: messages.id,
      direction: messages.direction,
      authorCustomerId: messages.authorCustomerId,
      authorAgentId: messages.authorAgentId,
      customer: { name: customers.name, email: customers.primaryEmail },
      agent: { name: agents.name, email: agents.email },
      bodyText: messages.bodyText,
      bodyHtml: messages.bodyHtmlSanitized,
      sentStatus: messages.sentStatus,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .leftJoin(customers, eq(customers.id, messages.authorCustomerId))
    .leftJoin(agents, eq(agents.id, messages.authorAgentId))
    .where(and(eq(messages.conversationId, conversationId), gt(messages.id, after)))
    .orderBy(asc(messages.id))
    .limit(limit + 1);
  const { items, nextCursor } = page(rows, limit);
  const files =
    items.length === 0
      ? []
      : await db
          .select({
            id: attachments.id,
            messageId: attachments.messageId,
            filename: attachments.filename,
            contentType: attachments.contentType,
            size: attachments.size,
          })
          .from(attachments)
          .where(
            inArray(
              attachments.messageId,
              items.map((m) => m.id),
            ),
          )
          .orderBy(asc(attachments.id));
  return {
    items: items.map(({ customer, agent, ...m }) => ({
      ...m,
      /** Null for mail a rule wrote, or that was sent from another mail app. */
      author: customer ?? agent,
      attachments: files.filter((f) => f.messageId === m.id),
    })),
    nextCursor,
  };
}

export async function getAttachment(db: Executor, id: number) {
  const [row] = await db.select().from(attachments).where(eq(attachments.id, id));
  if (!row) throw new Rejected(strings.errors.attachmentNotFound(id), 404);
  return row;
}

/** Newest first. */
export async function listCustomers(
  db: Executor,
  { q, before, limit }: { q?: string; before?: number; limit: number },
) {
  const like = q && `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const rows = await db
    .select()
    .from(customers)
    .where(
      and(
        isNull(customers.mergedIntoId),
        before ? lt(customers.id, before) : undefined,
        like ? or(ilike(customers.primaryEmail, like), ilike(customers.name, like)) : undefined,
      ),
    )
    .orderBy(desc(customers.id))
    .limit(limit + 1);
  return page(rows, limit);
}

export async function getCustomer(db: Executor, id: number) {
  const [row] = await db.select().from(customers).where(eq(customers.id, id));
  if (!row) throw new Rejected(strings.errors.customerNotFound(id), 404);
  return row;
}

/** Custom fields are merged into the ones already there. */
export function updateCustomer(
  db: Executor,
  id: number,
  { name, customFields }: { name?: string; customFields?: Record<string, unknown> },
) {
  return db.transaction(async (tx) => {
    const merged = customFields
      ? sql`${customers.customFields} || ${JSON.stringify(customFields)}::jsonb`
      : undefined;
    const [row] = await tx
      .update(customers)
      .set({ name, customFields: merged })
      .where(eq(customers.id, id))
      .returning();
    if (!row) throw new Rejected(strings.errors.customerNotFound(id), 404);
    await tx.insert(events).values({ type: 'customer.updated', payload: { customerId: id } });
    return row;
  });
}

export async function listTags(
  db: Executor,
  { after = 0, limit }: { after?: number; limit: number },
) {
  const rows = await db
    .select()
    .from(tags)
    .where(gt(tags.id, after))
    .orderBy(tags.id)
    .limit(limit + 1);
  return page(rows, limit);
}

export const listAgents = (db: Executor) =>
  db
    .select({
      id: agents.id,
      name: agents.name,
      email: agents.email,
      role: { id: roles.id, name: roles.name, builtIn: roles.builtIn },
      /** False once an admin has taken their access away. */
      hasAccess: sql<boolean>`${agents.passwordHash} is not null`,
      /** Has been sent a link, and has not chosen a password yet. */
      invited: sql<boolean>`coalesce(${agents.passwordHash} = ${UNSET_PASSWORD}, false)`,
    })
    .from(agents)
    .innerJoin(roles, eq(roles.id, agents.roleId))
    .orderBy(agents.id);

export const listMailboxes = (db: Executor) =>
  db
    .select({
      id: mailboxes.id,
      address: mailboxes.address,
      fromName: mailboxes.fromName,
      filterMode: mailboxes.filterMode,
      transportType: mailboxes.transportType,
      importing: sql<boolean>`coalesce(${mailboxes.syncCursor} like '%"import":%', false)`,
      // Written to match the conversations_recent index, which finds it without a scan.
      lastActivity: sql<string | null>`(
        select coalesce(c.last_message_at, c.created_at) from conversations c
        where c.mailbox_id = ${mailboxes}.id and c.merged_into_id is null
        order by coalesce(c.last_message_at, c.created_at) desc, c.id desc limit 1)`.mapWith(
        (at: string) => new Date(at).toISOString(),
      ),
    })
    .from(mailboxes)
    .orderBy(mailboxes.id);

export const listTeams = (db: Executor) => db.select().from(teams).orderBy(teams.id);

/** Your own, and with `shared` the shared ones too. */
const manageable = (id: number, agentId: number, shared: boolean) =>
  and(eq(views.id, id), or(shared ? isNull(views.ownerId) : undefined, eq(views.ownerId, agentId)));

export async function deleteView(db: Executor, id: number, agentId: number, shared = false) {
  const rows = await db
    .delete(views)
    .where(manageable(id, agentId, shared))
    .returning();
  if (rows.length === 0) throw new Rejected(strings.errors.viewNotFound(id), 404);
}

export async function renameView(
  db: Executor,
  id: number,
  name: string,
  agentId: number,
  shared = false,
) {
  const [view] = await db
    .update(views)
    .set({ name })
    .where(manageable(id, agentId, shared))
    .returning();
  if (!view) throw new Rejected(strings.errors.viewNotFound(id), 404);
  return view;
}
