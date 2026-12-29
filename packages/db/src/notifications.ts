import type { Notification } from '@tilde/shared';
import { sql } from 'drizzle-orm';
import type { Executor } from './client';
import {
  agents,
  conversationAssignees,
  conversationReads,
  conversations,
  customers,
  events,
  messages,
} from './schema';

/** The number shown says no more than this. */
export const MAX_UNREAD = 100;
const MAX_ITEMS = 100;
/** How long rules get to move a ticket out of sight. After that they are not running. */
const RULES_SECONDS = 20;
/**
 * Events are numbered as they are written, and appear when their transaction ends, so one can turn
 * up below another. The cursor stays this far behind. It has to be longer than the time above.
 */
const SETTLED_SECONDS = 60;

/**
 * What to tell an agent about, newest first: a new ticket nobody has, a customer's answer on a
 * ticket of theirs, and a ticket someone else or a rule gave them. Never what they did or read.
 *
 * Ask again with `after` set to the last `cursor`. An event that is still young comes again, with
 * the same id, so callers have to remember which they have seen.
 */
export async function notificationsFor(db: Executor, agentId: number, after?: number) {
  const [settled] = await db.execute<{ id: string }>(sql`
    select id from ${events} where created_at < now() - ${SETTLED_SECONDS} * interval '1 second'
    order by id desc limit 1`);
  const cursor = Math.max(after ?? 0, Number(settled?.id ?? 0));

  const mine = sql`exists (select 1 from ${conversationAssignees} as a
    where a.conversation_id = c.id and a.agent_id = ${agentId})`;
  const unclaimed = sql`not exists (select 1 from ${conversationAssignees} as a
    where a.conversation_id = c.id)`;
  const lastRead = sql`coalesce((select r.last_read_message_id from ${conversationReads} as r
    where r.conversation_id = c.id and r.agent_id = ${agentId}), 0)`;

  const rows = await db.execute<
    Omit<Notification, 'id' | 'conversationId'> & Record<string, unknown>
  >(sql`
    with recent as materialized (
      select id, type, payload from ${events}
      where id > ${after ?? cursor}
        and type in ('conversation.created', 'message.inbound', 'conversation.assigned')
        and (rules_processed_at is not null
          or created_at < now() - ${RULES_SECONDS} * interval '1 second')
      order by id desc limit 1000)
    select e.id, c.id as "conversationId", c.subject, coalesce(p.name, p.primary_email) as customer,
      case e.type when 'conversation.created' then 'new'
        when 'message.inbound' then 'answer' else 'assigned' end as kind,
      case when e.type = 'conversation.assigned' then b.name end as by
    from recent as e
    join ${conversations} as c on c.id = (e.payload->>'conversationId')::bigint
    join ${customers} as p on p.id = c.customer_id
    left join ${agents} as b on b.id = (e.payload->>'byAgentId')::bigint
    where c.merged_into_id is null and c.status not in ('spam', 'trash')
      and case e.type
        when 'conversation.created' then c.status = 'open' and ${unclaimed}
          and (e.payload->>'messageId')::bigint > ${lastRead}
        when 'message.inbound' then ${mine}
          and (e.payload->>'messageId')::bigint > ${lastRead}
          -- An out-of-office message is not an answer, and a first message is a new ticket.
          and e.payload->>'automated' is distinct from 'auto-reply'
          and exists (select 1 from ${messages} as m where m.conversation_id = c.id
            and m.id < (e.payload->>'messageId')::bigint)
        else ${mine}
          and e.payload->'assigneeIds' @> to_jsonb(${agentId}::bigint)
          and not e.payload->'previousAssigneeIds' @> to_jsonb(${agentId}::bigint)
          and (e.payload->>'byAgentId')::bigint is distinct from ${agentId}
      end
    order by e.id desc limit ${MAX_ITEMS}`);

  const [counted] = await db.execute<{ count: number }>(sql`
    select count(*)::int as count from (
      select 1 from ${conversations} as c
      where c.status = 'open' and c.merged_into_id is null and (${unclaimed} or ${mine})
        and exists (select 1 from ${messages} as m where m.conversation_id = c.id
          and m.author_agent_id is distinct from ${agentId} and m.id > ${lastRead})
      limit ${MAX_UNREAD}) as unread`);

  return {
    items: rows.map((row): Notification => ({
      ...(row as unknown as Notification),
      id: Number(row.id),
      conversationId: Number(row.conversationId),
    })),
    cursor,
    /** Open tickets that are theirs or nobody's, with something they have not read. */
    unread: counted!.count,
  };
}
