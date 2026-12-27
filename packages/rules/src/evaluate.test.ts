import { describe, expect, it } from 'vitest';
import { type Facts, matchingRules, mayRun, parseConditions, type Rule, triggerFor } from './index';

const facts: Facts = {
  subject: 'Invoice problem',
  body: 'I was charged TWICE',
  from: 'ada@example.org',
  status: 'open',
  assigneeId: [],
  teamId: null,
  mailboxId: 1,
  channel: 'email',
  language: null,
  tags: ['vip'],
};

const rule = (id: number, position: number, extra: Partial<Rule> = {}): Rule => ({
  id,
  position,
  trigger: 'message.inbound',
  conditions: [],
  actions: [],
  enabled: true,
  ...extra,
});

describe('matchingRules', () => {
  it('runs in position order, then by id', () => {
    const rules = [rule(3, 2), rule(2, 1), rule(1, 2)];
    expect(matchingRules(rules, 'message.inbound').map((r) => r.id)).toEqual([2, 1, 3]);
  });

  it('skips disabled rules and other triggers', () => {
    const rules = [rule(1, 1, { enabled: false }), rule(2, 2, { trigger: 'snooze.expired' })];
    expect(matchingRules(rules, 'message.inbound')).toEqual([]);
  });
});

describe('conditions', () => {
  const holds = (...conditions: unknown[]) => parseConditions(conditions)(facts);

  it('matches text ignoring case', () => {
    expect(holds({ field: 'body', op: 'contains', value: 'twice' })).toBe(true);
    expect(holds({ field: 'subject', op: 'is', value: 'invoice PROBLEM' })).toBe(true);
    expect(holds({ field: 'from', op: 'not_contains', value: '@example.org' })).toBe(false);
  });

  it('matches any one of several assignees', () => {
    const test = (op: string, value: number) =>
      parseConditions([{ field: 'assigneeId', op, value }])({ ...facts, assigneeId: [1, 12] });
    expect(test('is', 12)).toBe(true);
    expect(test('is_not', 1)).toBe(false);
    // Whole ids, not digits inside one.
    expect(test('contains', 2)).toBe(false);
  });

  it('handles empty values, numbers and tags', () => {
    expect(holds({ field: 'assigneeId', op: 'is_empty' })).toBe(true);
    expect(holds({ field: 'mailboxId', op: 'is', value: 1 })).toBe(true);
    expect(holds({ field: 'tags', op: 'contains', value: 'VIP' })).toBe(true);
    expect(holds({ field: 'tags', op: 'contains', value: 'vi' })).toBe(false);
  });

  it('requires every condition', () => {
    expect(
      holds(
        { field: 'status', op: 'is', value: 'open' },
        { field: 'status', op: 'is_not', value: 'open' },
      ),
    ).toBe(false);
    expect(holds()).toBe(true);
  });

  it('rejects conditions it does not understand', () => {
    expect(() => holds({ field: 'password', op: 'is', value: 'x' })).toThrow();
    expect(() => holds({ field: 'body', op: 'matches', value: '.*' })).toThrow();
    expect(() => holds({ field: 'body', op: 'contains', value: '' })).toThrow();
  });
});

describe('triggerFor', () => {
  it.each([
    ['conversation.created', {}, 'conversation.created'],
    ['message.inbound', {}, 'message.inbound'],
    ['conversation.assigned', {}, 'conversation.assigned'],
    ['conversation.status_changed', { cause: 'wake' }, 'snooze.expired'],
    ['conversation.status_changed', { cause: 'close' }, 'conversation.updated'],
    ['conversation.merged', {}, 'conversation.updated'],
    ['message.sent', {}, null],
    ['rule.executed', {}, null],
  ])('%s %j', (type, payload, expected) => {
    expect(triggerFor(type, payload)).toBe(expected);
  });
});

it('caps executions per conversation', () => {
  expect(mayRun(9)).toBe(true);
  expect(mayRun(10)).toBe(false);
});
