import { describe, expect, it } from 'vitest';
import { type Action, parseMacroActions, parseRuleActions, permissionFor } from './actions';

describe('actions', () => {
  it('accepts the whole vocabulary', () => {
    const actions = [
      { type: 'reply', text: 'Hi' },
      { type: 'add_note', text: 'Note' },
      { type: 'set_status', status: 'closed' },
      { type: 'assign', assigneeId: 1 },
      { type: 'add_tag', tag: 'billing' },
      { type: 'remove_tag', tag: 'billing' },
      { type: 'snooze', minutes: 60 },
      { type: 'merge', targetId: 2 },
      { type: 'set_field', field: 'customer.plan', value: 'pro' },
      { type: 'mark_checked' },
    ];
    expect(parseMacroActions(actions)).toEqual(actions);
  });

  it.each([
    [{ type: 'delete_everything' }],
    [{ type: 'reply', text: '' }],
    [{ type: 'assign' }],
    [{ type: 'snooze', minutes: -1 }],
    [{ type: 'set_field', field: 'status', value: 'open' }],
    [{ type: 'set_field', field: 'customer.__proto__', value: 'x' }],
  ])('rejects %j', (action) => {
    expect(() => parseMacroActions([action])).toThrow();
  });

  it.each<[string, Action, Parameters<typeof permissionFor>[1]?]>([
    ['tickets.reply', { type: 'reply', text: 'Hi' }],
    ['tickets.note', { type: 'add_note', text: 'Hi' }],
    ['tickets.assign', { type: 'assign', assigneeId: null }],
    ['tickets.status', { type: 'snooze', minutes: 1 }],
    ['tickets.status', { type: 'set_status', status: 'open' }, 'closed'],
    ['tickets.discard', { type: 'set_status', status: 'trash' }, 'open'],
    // Also needed to take a ticket back out.
    ['tickets.discard', { type: 'set_status', status: 'open' }, 'spam'],
    ['tickets.edit', { type: 'set_field', field: 'subject', value: 'x' }],
    ['customers.edit', { type: 'set_field', field: 'customer.plan', value: 'x' }],
    ['tickets.merge', { type: 'merge', targetId: 1 }],
  ])('needs %s for %j', (permission, action, status) => {
    expect(permissionFor(action, status)).toBe(permission);
  });

  it('lets only rules apply a macro, so macros cannot recurse', () => {
    const apply = [{ type: 'apply_macro', macroId: 1 }];
    expect(parseRuleActions(apply)).toEqual(apply);
    expect(() => parseMacroActions(apply)).toThrow();
  });
});
