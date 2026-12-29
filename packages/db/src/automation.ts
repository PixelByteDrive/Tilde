import {
  type Action,
  checked,
  mustAllow,
  parseMacroActions,
  parseRuleActions,
  permissionFor,
  Rejected,
  type RuleAction,
} from '@tilde/core';
import { type Condition, readConditions, type Trigger, TRIGGERS } from '@tilde/rules';
import type { Permission } from '@tilde/shared/permissions';
import { strings } from '@tilde/shared/strings';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Executor, Tx } from './client';
import {
  agents,
  conversations,
  conversationStatus,
  macros,
  mailboxes,
  rules,
  teams,
} from './schema';

/** Rules and macros as people write them. Running them is in `rules.ts` and `actions.ts`. */
export interface NewRule {
  name: string;
  trigger: string;
  conditions: unknown;
  actions: unknown;
  enabled?: boolean;
}

const { fix, inAction, inCondition } = strings.errors;

/**
 * Looks up what a rule or macro names. The schemas cannot see that a person or ticket is not
 * there, and it would only show later, as a rule that never works.
 */
function finder(tx: Tx) {
  return {
    person: async (id: number) => (await tx.$count(agents, eq(agents.id, id))) > 0,
    team: async (id: number) => (await tx.$count(teams, eq(teams.id, id))) > 0,
    mailbox: async (id: number) => (await tx.$count(mailboxes, eq(mailboxes.id, id))) > 0,
    ticket: async (id: number) =>
      (await tx.$count(
        conversations,
        and(eq(conversations.id, id), isNull(conversations.mergedIntoId)),
      )) > 0,
    // Locked, so that it cannot be deleted before the rule naming it is saved.
    macro: async (id: number) =>
      (await tx.select().from(macros).where(eq(macros.id, id)).for('share')).length > 0,
  };
}

async function checkActions(tx: Tx, actions: RuleAction[]) {
  const find = finder(tx);
  for (const [at, action] of actions.entries()) {
    const need = (found: boolean, message: string) => {
      if (!found) throw new Rejected(inAction(at + 1, message), 400);
    };
    if (action.type === 'add_assignee' || action.type === 'remove_assignee') {
      need(await find.person(action.agentId), fix.person);
    } else if (action.type === 'assign') {
      if (action.assigneeId) need(await find.person(action.assigneeId), fix.person);
      if (action.teamId) need(await find.team(action.teamId), fix.team);
    } else if (action.type === 'merge') {
      need(await find.ticket(action.targetId), fix.ticket);
    } else if (action.type === 'apply_macro') {
      need(await find.macro(action.macroId), fix.macro);
    }
  }
}

async function checkConditions(tx: Tx, conditions: Condition[]) {
  const find = finder(tx);
  for (const [at, condition] of conditions.entries()) {
    if (condition.op === 'is_empty') continue;
    const { field, value } = condition;
    const need = (found: boolean, message: string) => {
      if (!found) throw new Rejected(inCondition(at + 1, message), 400);
    };
    const id = Number.isSafeInteger(Number(value)) ? Number(value) : 0;
    if (field === 'assigneeId') need(await find.person(id), fix.person);
    if (field === 'teamId') need(await find.team(id), fix.team);
    if (field === 'mailboxId') need(await find.mailbox(id), fix.mailbox);
    if (field === 'status') {
      need((conversationStatus.enumValues as unknown[]).includes(value), fix.status);
    }
  }
}

/** A rule that can run, or an error that says what to fix. */
async function checkedRule(tx: Tx, rule: Omit<NewRule, 'name' | 'enabled'>) {
  if (!TRIGGERS.includes(rule.trigger as Trigger)) throw new Rejected(fix.trigger, 400);
  const conditions = checked(inCondition, () => readConditions(rule.conditions));
  await checkConditions(tx, conditions);
  return { trigger: rule.trigger, conditions, actions: await checkedActions(tx, rule.actions) };
}

async function checkedActions(tx: Tx, value: unknown, parse = parseRuleActions) {
  const actions = checked(inAction, () => parse(value));
  if (actions.length === 0) throw new Rejected(fix.noActions, 400);
  await checkActions(tx, actions);
  return actions;
}

/** In the order they run. */
export const listRules = (db: Executor) =>
  db.select().from(rules).orderBy(asc(rules.position), asc(rules.id));

/** A new rule runs last, unless told otherwise. */
export function createRule(
  db: Executor,
  { name, enabled, position, ...rule }: NewRule & { position?: number },
) {
  return db.transaction(async (tx) => {
    const last = sql<number>`(select coalesce(max(position), 0) + 1 from rules)`;
    const [created] = await tx
      .insert(rules)
      .values({ name, enabled, position: position ?? last, ...(await checkedRule(tx, rule)) })
      .returning();
    return created!;
  });
}

export function updateRule(db: Executor, id: number, change: Partial<NewRule>) {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(rules).where(eq(rules.id, id)).for('update');
    if (!before) throw new Rejected(strings.errors.ruleNotFound(id), 404);
    // Turning off a rule that no longer works has to work.
    const parts =
      Object.keys(change).join() === 'enabled' && !change.enabled
        ? {}
        : await checkedRule(tx, { ...before, ...change });
    const [after] = await tx
      .update(rules)
      .set({ name: change.name, enabled: change.enabled, ...parts })
      .where(eq(rules.id, id))
      .returning();
    return after!;
  });
}

/** Takes every rule's id, so that an order made from an old list is noticed. */
export function reorderRules(db: Executor, ids: number[]) {
  return db.transaction(async (tx) => {
    const current = await tx.select({ id: rules.id }).from(rules).orderBy(rules.id).for('update');
    const wanted = [...ids].sort((a, b) => a - b);
    if (wanted.join() !== current.map((rule) => rule.id).join()) {
      throw new Rejected(strings.errors.rulesChanged);
    }
    for (const [at, id] of ids.entries()) {
      await tx
        .update(rules)
        .set({ position: at + 1 })
        .where(eq(rules.id, id));
    }
  });
}

export async function deleteRule(db: Executor, id: number) {
  const rows = await db.delete(rules).where(eq(rules.id, id)).returning();
  if (rows.length === 0) throw new Rejected(strings.errors.ruleNotFound(id), 404);
}

export const listMacros = (db: Executor) => db.select().from(macros).orderBy(macros.id);

/** Its name is what people pick it by, so two cannot share one. */
async function named<T>(name: string | undefined, save: () => Promise<T>) {
  try {
    return await save();
  } catch (error) {
    const { code } = ((error as Error).cause ?? {}) as { code?: string };
    if (code === '23505') throw new Rejected(strings.errors.macroNameTaken(name ?? ''));
    throw error;
  }
}

/** Who makes or changes a macro. */
export interface MacroMaker {
  admin: boolean;
  permissions: ReadonlySet<Permission>;
}

/**
 * Whoever saves a macro has to be allowed all that is in it. Otherwise they could have a
 * colleague do, without noticing, what they may not do themselves.
 */
async function macroActions(tx: Tx, { permissions }: MacroMaker, value: unknown) {
  const actions = (await checkedActions(tx, value, parseMacroActions)) as Action[];
  for (const action of actions) mustAllow(permissions, permissionFor(action));
  return actions;
}

export function createMacro(db: Executor, maker: MacroMaker, name: string, actions: unknown) {
  return named(name, () =>
    db.transaction(async (tx) => {
      const [macro] = await tx
        .insert(macros)
        .values({ name, actions: await macroActions(tx, maker, actions) })
        .returning();
      return macro!;
    }),
  );
}

const rulesRunning = async (tx: Tx, id: number) =>
  (await listRules(tx)).filter((rule) =>
    (rule.actions as RuleAction[]).some((a) => a.type === 'apply_macro' && a.macroId === id),
  );

export function updateMacro(
  db: Executor,
  maker: MacroMaker,
  id: number,
  { name, actions }: { name?: string; actions?: unknown },
) {
  return named(name, () =>
    db.transaction(async (tx) => {
      const [before] = await tx.select().from(macros).where(eq(macros.id, id)).for('update');
      if (!before) throw new Rejected(strings.errors.macroNotFound(id), 404);
      // A rule does what its macro says by itself, for every ticket, and only admins make rules.
      if (!maker.admin && (await rulesRunning(tx, id)).length > 0) {
        throw new Rejected(strings.errors.macroInRule, 403);
      }
      let list: Action[] | undefined;
      if (actions !== undefined) list = await macroActions(tx, maker, actions);
      else if (!maker.admin) {
        // Under a new name it could be run by mistake, so that takes the same permissions.
        for (const action of before.actions as Action[]) {
          mustAllow(maker.permissions, permissionFor(action));
        }
      }
      const [macro] = await tx
        .update(macros)
        .set({ name, actions: list })
        .where(eq(macros.id, id))
        .returning();
      return macro!;
    }),
  );
}

/** Refused while a rule runs it, on or off, since that rule would stop working unnoticed. */
export function deleteMacro(db: Executor, id: number) {
  return db.transaction(async (tx) => {
    const [macro] = await tx.select().from(macros).where(eq(macros.id, id)).for('update');
    if (!macro) throw new Rejected(strings.errors.macroNotFound(id), 404);
    const using = await rulesRunning(tx, id);
    if (using.length > 0) {
      throw new Rejected(strings.errors.macroInUse(using.map((rule) => rule.name)));
    }
    await tx.delete(macros).where(eq(macros.id, id));
  });
}
