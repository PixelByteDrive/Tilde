import { strings } from '@tilde/shared/strings';
import { Rejected } from './errors';

export type ConversationStatus = 'open' | 'snoozed' | 'closed' | 'spam' | 'trash';

export type StatusEvent =
  | { type: 'snooze'; until: Date }
  | { type: 'wake' | 'close' | 'reopen' | 'inbound' | 'spam' | 'trash' | 'restore' };

const transitions: Record<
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
  // New mail does not pull a conversation out of spam or trash.
  spam: { restore: 'open', trash: 'trash', inbound: 'spam' },
  trash: { restore: 'open', inbound: 'trash' },
};

export function transition(from: ConversationStatus, event: StatusEvent) {
  const status = transitions[from][event.type];
  if (!status) throw new Rejected(strings.errors.badTransition(event.type, from));
  // Only snoozing lands on "snoozed", and it always carries a time.
  return { status, snoozedUntil: event.type === 'snooze' ? event.until : null };
}
