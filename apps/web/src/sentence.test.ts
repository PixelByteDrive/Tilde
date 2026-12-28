import { parseRuleActions } from '@tilde/core';
import { readConditions, TRIGGERS } from '@tilde/rules';
import { strings } from '@tilde/shared/strings';
import { describe, expect, it } from 'vitest';
import { type ActionDraft, type ConditionDraft, type Names, replies } from './automation';
import { describeActions, describeRule } from './sentence';

const names: Names = {
  agents: [{ id: 1, name: 'Ann', hasAccess: true }],
  teams: [{ id: 2, name: 'Billing' }],
  mailboxes: [{ id: 3, name: 'help@example.org' }],
  macros: [{ id: 4, name: 'Refund', actions: [{ type: 'reply', text: 'Sent' }] }],
};

const say = (conditions: ConditionDraft[], actions: ActionDraft[]) =>
  describeRule({ trigger: 'message.inbound', conditions, actions }, names);

describe('describeRule', () => {
  it('reads as one sentence', () => {
    expect(
      say(
        [
          { field: 'subject', op: 'contains', value: 'invoice' },
          { field: 'assigneeId', op: 'is_empty' },
          { field: 'mailboxId', op: 'is_not', value: 3 },
        ],
        [
          { type: 'add_tag', tag: 'billing' },
          { type: 'add_assignee', agentId: 1 },
        ],
      ),
    ).toBe(
      'When a customer writes in, if the subject contains “invoice”, the assignee is nobody, and the mailbox is not help@example.org, then add the tag “billing” and assign Ann.',
    );
  });

  it('leaves out the conditions when there are none', () => {
    expect(say([], [{ type: 'set_status', status: 'closed' }])).toBe(
      'When a customer writes in, set the status to Resolved.',
    );
  });

  it('marks what is not filled in yet, or is gone', () => {
    expect(say([{ field: '', op: 'is' }], [{ type: 'reply', text: ' ' }])).toBe(
      'When a customer writes in, if …, then send the reply ….',
    );
    expect(say([], [{ type: 'apply_macro', macroId: 99 }])).toContain('deleted');
  });
});

describe('describeActions', () => {
  it.each<[string, ActionDraft]>([
    ['snooze it for 2 days', { type: 'snooze', minutes: 2880 }],
    ['snooze it for 1 hour', { type: 'snooze', minutes: 60 }],
    ['snooze it for 90 minutes', { type: 'snooze', minutes: 90 }],
    ['mark its threading as checked', { type: 'mark_checked' }],
    ['unassign everyone', { type: 'assign', assigneeId: null }],
    ['hand it to the team Billing', { type: 'assign', teamId: 2 }],
    ['assign only Ann and take it off its team', { type: 'assign', assigneeId: 1, teamId: null }],
    [
      'set the customer’s plan to “gold”',
      { type: 'set_field', field: 'customer.plan', value: 'gold' },
    ],
    ['run the macro “Refund”', { type: 'apply_macro', macroId: 4 }],
  ])('%s', (sentence, action) => {
    expect(describeActions([action], names)).toBe(sentence);
    // The engine takes what the editor describes.
    expect(() => parseRuleActions([action])).not.toThrow();
  });
});

it('offers exactly what the engine supports', () => {
  const { actions, fields, comparisons, triggers } = strings.automation;
  expect(Object.keys(triggers).sort()).toEqual([...TRIGGERS].sort());
  for (const field of Object.keys(fields)) {
    for (const op of Object.keys(comparisons)) {
      const value = op === 'is_empty' ? {} : { value: 'x' };
      expect(() => readConditions([{ field, op, ...value }])).not.toThrow();
    }
  }
  for (const type of Object.keys(actions)) {
    // Refused for what is missing, not for being unknown.
    expect(() => parseRuleActions([{ type }])).not.toThrow(strings.errors.fix.action);
  }
});

it('notices mail that goes out through a macro', () => {
  expect(replies([{ type: 'apply_macro', macroId: 4 }], names.macros)).toBe(true);
  expect(replies([{ type: 'add_note', text: 'x' }], names.macros)).toBe(false);
});
