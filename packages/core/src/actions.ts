import { z } from 'zod';
import { strings } from '@tilde/shared/strings';

const id = z.number().int().positive();
const text = z.string().trim().min(1).max(100_000);
const tag = z.string().trim().min(1).max(100);

const action = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('reply'), text }),
  z.strictObject({ type: z.literal('add_note'), text }),
  z.strictObject({
    type: z.literal('set_status'),
    status: z.enum(['open', 'closed', 'spam', 'trash']),
  }),
  z
    .strictObject({
      type: z.literal('assign'),
      assigneeId: id.nullable().optional(),
      teamId: id.nullable().optional(),
    })
    .refine(
      (a) => a.assigneeId !== undefined || a.teamId !== undefined,
      strings.errors.nothingToAssign,
    ),
  z.strictObject({ type: z.literal('add_assignee'), agentId: id }),
  z.strictObject({ type: z.literal('remove_assignee'), agentId: id }),
  z.strictObject({ type: z.literal('add_tag'), tag }),
  z.strictObject({ type: z.literal('remove_tag'), tag }),
  z.strictObject({ type: z.literal('snooze'), minutes: z.number().int().min(1).max(525_600) }),
  z.strictObject({ type: z.literal('merge'), targetId: id }),
  /** Someone has looked at a ticket flagged because mail may belong to another one. */
  z.strictObject({ type: z.literal('mark_checked') }),
  z.strictObject({
    type: z.literal('set_field'),
    field: z.string().regex(/^(subject|language|customer\.[a-z][a-z0-9_]{0,49})$/),
    value: z.string().trim().min(1).max(1000),
  }),
]);
const applyMacro = z.strictObject({ type: z.literal('apply_macro'), macroId: id });

export type Action = z.infer<typeof action>;
export type RuleAction = Action | z.infer<typeof applyMacro>;

/** What a macro may contain. */
export const parseMacroActions = (value: unknown): Action[] => z.array(action).max(50).parse(value);

/** A rule may also apply a macro. */
export const parseRuleActions = (value: unknown): RuleAction[] =>
  z
    .array(z.union([action, applyMacro]))
    .max(50)
    .parse(value);
