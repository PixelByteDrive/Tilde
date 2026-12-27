import { describe, expect, it } from 'vitest';
import { type ConversationStatus, type StatusEvent, transition } from './status';

const until = new Date('2027-01-01T00:00:00Z');
const event = (type: StatusEvent['type']) =>
  (type === 'snooze' ? { type, until } : { type }) as StatusEvent;

/** Every allowed move. Anything missing here must throw. */
const table: Record<
  ConversationStatus,
  Partial<Record<StatusEvent['type'], ConversationStatus>>
> = {
  open: { snooze: 'snoozed', close: 'closed', spam: 'spam', trash: 'trash', inbound: 'open' },
  snoozed: {
    snooze: 'snoozed',
    wake: 'open',
    reopen: 'open',
    inbound: 'open',
    close: 'closed',
    spam: 'spam',
    trash: 'trash',
  },
  closed: { reopen: 'open', inbound: 'open', spam: 'spam', trash: 'trash' },
  spam: { restore: 'open', trash: 'trash', inbound: 'spam' },
  trash: { restore: 'open', inbound: 'trash' },
};
const events: StatusEvent['type'][] = [
  'snooze',
  'wake',
  'close',
  'reopen',
  'inbound',
  'spam',
  'trash',
  'restore',
];

describe('transition', () => {
  for (const from of Object.keys(table) as ConversationStatus[]) {
    it.each(events)(`${from} on %s`, (type) => {
      const to = table[from][type];
      if (!to) return expect(() => transition(from, event(type))).toThrow('Cannot');
      expect(transition(from, event(type))).toEqual({
        status: to,
        snoozedUntil: to === 'snoozed' ? until : null,
      });
    });
  }
});
