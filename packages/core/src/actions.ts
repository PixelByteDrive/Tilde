import { z } from 'zod';
import type { Permission } from '@tilde/shared/permissions';
import { strings } from '@tilde/shared/strings';
import type { ConversationStatus } from './status';

const { fix } = strings.errors;

const id = (message: string) => z.number(message).int(message).positive(message);
const words = (message: string, max: number) => z.string(message).trim().min(1, message).max(max);
const text = words(fix.text, 100_000);
const tag = words(fix.tag, 100);

const actions = [
  z.strictObject({ type: z.literal('reply'), text }),
  z.strictObject({ type: z.literal('add_note'), text }),
  z.strictObject({
    type: z.literal('set_status'),
    status: z.enum(['open', 'closed', 'spam', 'trash'], fix.status),
  }),
  z
    .strictObject({
      type: z.literal('assign'),
      assigneeId: id(fix.person).nullable().optional(),
      teamId: id(fix.team).nullable().optional(),
    })
    .refine(
      (a) => a.assigneeId !== undefined || a.teamId !== undefined,
      strings.errors.nothingToAssign,
    ),
  z.strictObject({ type: z.literal('add_assignee'), agentId: id(fix.person) }),
  z.strictObject({ type: z.literal('remove_assignee'), agentId: id(fix.person) }),
  z.strictObject({ type: z.literal('add_tag'), tag }),
  z.strictObject({ type: z.literal('remove_tag'), tag }),
  z.strictObject({
    type: z.literal('snooze'),
    minutes: z.number(fix.minutes).int(fix.minutes).min(1, fix.minutes).max(525_600, fix.minutes),
  }),
  z.strictObject({ type: z.literal('merge'), targetId: id(fix.ticket) }),
  /** Someone has looked at a ticket flagged because mail may belong to another one. */
  z.strictObject({ type: z.literal('mark_checked') }),
  z.strictObject({
    type: z.literal('set_field'),
    field: z
      .string(fix.field)
      .regex(/^(subject|language|customer\.[a-z][a-z0-9_]{0,49})$/, fix.field),
    value: words(fix.value, 1000),
  }),
] as const;
const applyMacro = z.strictObject({ type: z.literal('apply_macro'), macroId: id(fix.macro) });
const action = z.discriminatedUnion('type', actions, fix.action);
const ruleAction = z.discriminatedUnion('type', [...actions, applyMacro], fix.action);

export type Action = z.infer<typeof action>;
export type RuleAction = z.infer<typeof ruleAction>;

/**
 * What someone needs to be allowed for an action, on a ticket with this status. There is no
 * default, so a new kind of action does not compile until it is given an answer here.
 */
export function permissionFor(action: Action, status?: ConversationStatus): Permission {
  switch (action.type) {
    case 'reply':
      return 'tickets.reply';
    case 'add_note':
      return 'tickets.note';
    case 'assign':
    case 'add_assignee':
    case 'remove_assignee':
      return 'tickets.assign';
    case 'set_status':
      // Opening a ticket that is in spam or trash takes it back out.
      return [action.status, status].some((s) => s === 'spam' || s === 'trash')
        ? 'tickets.discard'
        : 'tickets.status';
    case 'snooze':
      return 'tickets.status';
    case 'add_tag':
    case 'remove_tag':
    case 'mark_checked':
      return 'tickets.edit';
    case 'set_field':
      return action.field.startsWith('customer.') ? 'customers.edit' : 'tickets.edit';
    case 'merge':
      return 'tickets.merge';
  }
}

/** What a macro may contain. */
export const parseMacroActions = (value: unknown): Action[] => z.array(action).max(50).parse(value);

/** A rule may also apply a macro. */
export const parseRuleActions = (value: unknown): RuleAction[] =>
  z.array(ruleAction).max(50).parse(value);
