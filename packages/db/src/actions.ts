import { type Action, mustAllow, parseMacroActions, permissionFor, Rejected } from '@tilde/core';
import type { Permission } from '@tilde/shared/permissions';
import type { Storage } from '@tilde/storage';
import { and, eq, sql } from 'drizzle-orm';
import { strings } from '@tilde/shared/strings';
import type { Executor, Tx } from './client';
import { lockLive, mergeConversations } from './conversations';
import { addNote, queueReply } from './replies';
import { conversations, conversationTags, customers, events, macros, tags } from './schema';
import { changeStatus } from './status';
import { assignConversation, snoozeConversation } from './tickets';

export interface ActionContext {
  storage: Storage;
  secretKey: string | undefined;
  /** Null when a rule or an integration is acting. */
  agentId: number | null;
  /** What whoever is acting may do. Checked for every action, also those in a macro. */
  permissions: ReadonlySet<Permission>;
  /** Set when the last customer mail came from a machine, which must not be answered. */
  automated?: boolean;
}

const updated = (tx: Tx, conversationId: number, change: Record<string, unknown>) =>
  tx.insert(events).values({
    type: 'conversation.updated',
    payload: { conversationId, ...change },
  });

async function run(tx: Tx, context: ActionContext, id: number, action: Action) {
  const [conversation] = await tx.select().from(conversations).where(eq(conversations.id, id));
  const { status, customerId } = conversation!;
  const { agentId } = context;
  mustAllow(context.permissions, permissionFor(action, status));

  switch (action.type) {
    case 'reply': {
      // A rule answering a machine could go back and forth for ever.
      if (agentId === null) {
        const [customer] = await tx.select().from(customers).where(eq(customers.id, customerId));
        if (context.automated || customer!.primaryEmail.endsWith('@invalid')) return;
      }
      await queueReply(tx, context, {
        conversationId: id,
        agentId,
        text: action.text,
        automatic: agentId === null,
      });
      return;
    }
    case 'add_note':
      await addNote(tx, { conversationId: id, agentId, text: action.text });
      return;
    case 'set_status': {
      if (action.status === status) return;
      const type =
        action.status === 'closed'
          ? 'close'
          : action.status === 'open'
            ? status === 'spam' || status === 'trash'
              ? 'restore'
              : 'reopen'
            : action.status;
      await changeStatus(tx, id, { type });
      return;
    }
    case 'assign':
      await assignConversation(tx, id, { ...action, by: agentId });
      return;
    case 'add_assignee':
      await assignConversation(tx, id, { add: action.agentId, by: agentId });
      return;
    case 'remove_assignee':
      await assignConversation(tx, id, { remove: action.agentId, by: agentId });
      return;
    case 'snooze':
      await snoozeConversation(tx, id, new Date(Date.now() + action.minutes * 60_000));
      return;
    case 'merge':
      await mergeConversations(tx, id, action.targetId);
      return;
    case 'add_tag': {
      await tx.insert(tags).values({ name: action.tag }).onConflictDoNothing();
      const [tag] = await tx.select().from(tags).where(eq(tags.name, action.tag));
      const added = await tx
        .insert(conversationTags)
        .values({ conversationId: id, tagId: tag!.id })
        .onConflictDoNothing()
        .returning();
      if (added.length > 0) await updated(tx, id, { addedTag: action.tag });
      return;
    }
    case 'remove_tag': {
      const removed = await tx
        .delete(conversationTags)
        .where(
          and(
            eq(conversationTags.conversationId, id),
            sql`${conversationTags.tagId} in (select id from ${tags} where name = ${action.tag})`,
          ),
        )
        .returning();
      if (removed.length > 0) await updated(tx, id, { removedTag: action.tag });
      return;
    }
    case 'mark_checked':
      if (!conversation!.needsReview) return;
      await tx
        .update(conversations)
        .set({ needsReview: false, updatedAt: sql`now()` })
        .where(eq(conversations.id, id));
      await updated(tx, id, { field: 'needsReview' });
      return;
    case 'set_field': {
      const { field, value } = action;
      if (field === 'subject' || field === 'language') {
        if (conversation![field] === value) return;
        await tx
          .update(conversations)
          .set({ [field]: value, updatedAt: sql`now()` })
          .where(eq(conversations.id, id));
      } else {
        const change = JSON.stringify({ [field.slice('customer.'.length)]: value });
        const changed = await tx
          .update(customers)
          .set({ customFields: sql`${customers.customFields} || ${change}::jsonb` })
          .where(
            and(
              eq(customers.id, customerId),
              sql`not ${customers.customFields} @> ${change}::jsonb`,
            ),
          )
          .returning();
        if (changed.length === 0) return;
      }
      await updated(tx, id, { field });
    }
  }
}

/** Runs actions in order, all or nothing. Macros and rules both come through here. */
export function runActions(
  db: Executor,
  context: ActionContext,
  conversationId: number,
  actions: Action[],
) {
  return db.transaction(async (tx) => {
    let id = await lockLive(tx, conversationId);
    for (const action of actions) {
      await run(tx, context, id, action);
      // After a merge, the rest applies to the surviving conversation.
      id = await lockLive(tx, id);
    }
  });
}

export async function runMacro(
  db: Executor,
  context: ActionContext,
  macroId: number,
  conversationId: number,
) {
  const [macro] = await db.select().from(macros).where(eq(macros.id, macroId));
  if (!macro) throw new Rejected(strings.errors.macroNotFound(macroId), 404);
  await runActions(db, context, conversationId, parseMacroActions(macro.actions));
}
