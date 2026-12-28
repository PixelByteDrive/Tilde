import { describe, expect, it } from 'vitest';
import { parseMacroActions, parseRuleActions } from './actions';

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

  it('lets only rules apply a macro, so macros cannot recurse', () => {
    const apply = [{ type: 'apply_macro', macroId: 1 }];
    expect(parseRuleActions(apply)).toEqual(apply);
    expect(() => parseMacroActions(apply)).toThrow();
  });
});
