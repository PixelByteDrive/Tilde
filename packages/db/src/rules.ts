import { parseRuleActions } from '@tilde/core';
import {
  type Facts,
  matchingRules,
  mayRun,
  parseConditions,
  type Rule,
  type Trigger,
  TRIGGERS,
  triggerFor,
} from '@tilde/rules';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { type ActionContext, runActions, runMacro } from './actions';
import type { Executor, Tx } from './client';
import { lockLive } from './conversations';
import {
  conversations,
  conversationTags,
  customers,
  events,
  messages,
  rules,
  tags,
} from './schema';
import { assigneesOf } from './tickets';

export async function createRule(
  db: Executor,
  rule: { name: string; trigger: Trigger; conditions: unknown; actions: unknown; position: number },
) {
  if (!TRIGGERS.includes(rule.trigger)) throw new Error(`Unknown trigger: ${rule.trigger}`);
  parseConditions(rule.conditions);
  const [created] = await db
    .insert(rules)
    .values({
      ...rule,
      conditions: rule.conditions as unknown[],
      actions: parseRuleActions(rule.actions),
    })
    .returning();
  return created!;
}

async function factsFor(tx: Tx, id: number, messageId: unknown): Promise<Facts> {
  const [row] = await tx
    .select()
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(eq(conversations.id, id));
  const [message] = await tx
    .select({ body: messages.bodyText })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, id),
        typeof messageId === 'number'
          ? eq(messages.id, messageId)
          : eq(messages.direction, 'inbound'),
      ),
    )
    .orderBy(desc(messages.id))
    .limit(1);
  const tagged = await tx
    .select({ name: tags.name })
    .from(conversationTags)
    .innerJoin(tags, eq(tags.id, conversationTags.tagId))
    .where(eq(conversationTags.conversationId, id));
  return {
    ...row!.conversations,
    assigneeId: await assigneesOf(tx, id),
    from: row!.customers.primaryEmail,
    body: message?.body ?? '',
    tags: tagged.map((t) => t.name),
  };
}

const count = async (tx: Tx, conversationId: number) => {
  const [row] = await tx
    .select({ runs: sql<number>`count(*)::int` })
    .from(events)
    .where(
      and(
        eq(events.type, 'rule.executed'),
        sql`${events.payload}->>'conversationId' = ${String(conversationId)}`,
        sql`${events.createdAt} > now() - interval '1 minute'`,
      ),
    );
  return row!.runs;
};

async function lastMailWasAutomated(tx: Tx, conversationId: number) {
  const [last] = await tx
    .select({ payload: events.payload })
    .from(events)
    .where(
      and(
        eq(events.type, 'message.inbound'),
        sql`${events.payload}->>'conversationId' = ${String(conversationId)}`,
      ),
    )
    .orderBy(desc(events.id))
    .limit(1);
  return !!last?.payload.automated;
}

async function apply(
  tx: Tx,
  context: ActionContext,
  trigger: Trigger,
  event: Record<string, unknown>,
) {
  const all = (await tx.select().from(rules)) as Rule[];
  for (const rule of matchingRules(all, trigger)) {
    const conversationId = await lockLive(tx, event.conversationId as number);
    try {
      // A savepoint: a rule that fails leaves nothing behind and the others still run.
      await tx.transaction(async (step) => {
        // Read again for each rule, so it sees what earlier rules changed.
        const facts = await factsFor(step, conversationId, event.messageId);
        if (!parseConditions(rule.conditions)(facts)) return;
        if (!mayRun(await count(step, conversationId))) {
          console.warn(`Rule ${rule.id} skipped: conversation ${conversationId} hit the limit`);
          return;
        }
        for (const action of parseRuleActions(rule.actions)) {
          if (action.type === 'apply_macro') {
            await runMacro(step, context, action.macroId, conversationId);
          } else {
            await runActions(step, context, conversationId, [action]);
          }
        }
        await step
          .insert(events)
          .values({ type: 'rule.executed', payload: { conversationId, ruleId: rule.id } });
      });
    } catch (error) {
      console.error(`Rule ${rule.id} failed: ${(error as Error).name}`);
    }
  }
}

/**
 * Runs the rules for the oldest unprocessed event, in one transaction with marking it done.
 * Returns false when there is nothing left. Several workers can call this at once.
 */
export function processNextEvent(db: Executor, context: Omit<ActionContext, 'agentId'>) {
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(events)
      .where(isNull(events.rulesProcessedAt))
      .orderBy(asc(events.id))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!event) return false;

    const trigger = triggerFor(event.type, event.payload);
    if (trigger && typeof event.payload.conversationId === 'number') {
      const automated = await lastMailWasAutomated(tx, event.payload.conversationId);
      await apply(tx, { ...context, agentId: null, automated }, trigger, event.payload);
    }
    await tx
      .update(events)
      .set({ rulesProcessedAt: sql`now()` })
      .where(eq(events.id, event.id));
    return true;
  });
}
