import { strings } from '@tilde/shared/strings';
import { z } from 'zod';

const { fix } = strings.errors;

export const TRIGGERS = [
  'conversation.created',
  'conversation.updated',
  'message.inbound',
  'conversation.assigned',
  'snooze.expired',
] as const;
export type Trigger = (typeof TRIGGERS)[number];

/** What a condition can look at. */
export interface Facts {
  subject: string;
  body: string;
  from: string;
  status: string;
  /** Everyone assigned. A rule's `is` matches any one of them. */
  assigneeId: number[];
  teamId: number | null;
  mailboxId: number;
  channel: string;
  language: string | null;
  tags: string[];
}

export interface Rule {
  id: number;
  position: number;
  trigger: string;
  conditions: unknown;
  actions: unknown;
  enabled: boolean;
}

const field = z.enum(
  [
    'subject',
    'body',
    'from',
    'status',
    'assigneeId',
    'teamId',
    'mailboxId',
    'channel',
    'language',
    'tags',
  ],
  fix.what,
);
const condition = z.discriminatedUnion(
  'op',
  [
    z.strictObject({ field, op: z.literal('is_empty') }),
    z.strictObject({
      field,
      op: z.enum(['is', 'is_not', 'contains', 'not_contains']),
      value: z.union(
        // Every text contains a space, so a blank value would match them all.
        [z.string().max(1000).regex(/\S/), z.number()],
        fix.value,
      ),
    }),
  ],
  fix.comparison,
);
export type Condition = z.infer<typeof condition>;

export const readConditions = (value: unknown): Condition[] =>
  z.array(condition).max(50).parse(value);

/** Checks stored conditions and returns a test that is true when all of them hold. */
export function parseConditions(value: unknown) {
  const conditions = readConditions(value);
  return (facts: Facts) =>
    conditions.every((c) => {
      const actual = facts[c.field];
      const list = (Array.isArray(actual) ? actual : [actual])
        .filter((item) => item !== null && item !== '')
        .map((item) => String(item).toLowerCase());
      if (c.op === 'is_empty') return list.length === 0;
      const wanted = String(c.value).toLowerCase();
      // For tags, "contains" means having that tag, not a fragment of one.
      const exact = c.op === 'is' || c.op === 'is_not' || Array.isArray(actual);
      const found = list.some((item) => (exact ? item === wanted : item.includes(wanted)));
      return c.op === 'is' || c.op === 'contains' ? found : !found;
    });
}

/** The enabled rules for a trigger, in the order they run. */
export function matchingRules<R extends Rule>(rules: R[], trigger: Trigger): R[] {
  return rules
    .filter((rule) => rule.enabled && rule.trigger === trigger)
    .sort((a, b) => a.position - b.position || a.id - b.id);
}

/** Which trigger an outbox event fires, if any. */
export function triggerFor(type: string, payload: Record<string, unknown>): Trigger | null {
  if (type === 'conversation.status_changed') {
    return payload.cause === 'wake' ? 'snooze.expired' : 'conversation.updated';
  }
  if (type === 'conversation.merged' || type === 'conversation.split')
    return 'conversation.updated';
  return TRIGGERS.find((trigger) => trigger === type) ?? null;
}

/** Rules that trigger each other would loop, so only this many run per conversation a minute. */
export const MAX_RUNS_PER_MINUTE = 10;
export const mayRun = (runsInLastMinute: number) => runsInLastMinute < MAX_RUNS_PER_MINUTE;
