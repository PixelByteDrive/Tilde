import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type BulkResult, type BulkUndo, MAX_BULK } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import { type ExternalToast, toast } from 'sonner';
import { api } from './api';
import { keepUnread, letRead } from './unread';

const words = strings.bulk;

interface Named {
  id: number;
  subject: string;
}
/** What was done, for the message that says so. */
export type Done = keyof typeof words.did;

interface Change {
  tickets: Named[];
  body: { actions: Record<string, unknown>[] } | { read: boolean };
  done: Done;
}

/** In as many requests as it takes, one after the other. */
async function send<T>(path: string, items: T[], body: (part: T[]) => object) {
  const results: BulkResult[] = [];
  for (let at = 0; at < items.length; at += MAX_BULK) {
    const answer = await api<{ results: BulkResult[] }>(path, body(items.slice(at, at + MAX_BULK)));
    results.push(...answer.results);
  }
  return results;
}

/**
 * One message at a time takes the place of the last. Whatever it does not have is said to be gone,
 * because the message box would otherwise keep it from the one before, such as an old Undo.
 */
const say = (
  how: 'success' | 'warning' | 'error',
  title: string,
  { description, duration, action }: Pick<ExternalToast, 'description' | 'duration' | 'action'>,
) => {
  // On a phone the bottom is where the bar for selected tickets is.
  const position = matchMedia('(max-width: 767px)').matches ? 'top-center' : undefined;
  toast[how](title, { id: 'bulk', description, duration, action, position });
};

/** Each reason once, with the tickets it is about. */
function reasons(results: BulkResult[], tickets: Named[]) {
  const byReason = new Map<string, string[]>();
  for (const { id, error } of results) {
    if (!error) continue;
    const subject = tickets.find((ticket) => ticket.id === id)?.subject ?? '';
    byReason.set(error, [...(byReason.get(error) ?? []), subject]);
  }
  return [...byReason].map(([reason, subjects]) => words.because(subjects, reason)).join(' ');
}

/**
 * Changes tickets, says how that went, and offers to undo it. Returns the ids of those that could
 * not be changed.
 */
export function useBulk() {
  const queries = useQueryClient();
  const settled = { onSettled: () => queries.invalidateQueries() };
  const failed = (error: Error) => say('error', words.failed, { description: error.message });

  const undo = useMutation({
    ...settled,
    mutationFn: async ({ changes, tickets }: { changes: BulkUndo[]; tickets: Named[] }) => {
      const read = changes.filter((change) => change.before.read !== undefined);
      const wasUnread = read.filter(({ now, before }) => (before.read ?? 0) < (now.read ?? 0));
      keepUnread(wasUnread.map((change) => change.id));
      letRead(read.filter((change) => !wasUnread.includes(change)).map((change) => change.id));
      const results = await send('/conversations/bulk/undo', changes, (part) => ({
        changes: part,
      }));
      const why = reasons(results, tickets);
      say(why ? 'warning' : 'success', why ? words.notAllUndone : words.undone, {
        description: why || undefined,
      });
    },
    onError: failed,
  });

  const change = useMutation({
    ...settled,
    mutationFn: async ({ tickets, body, done }: Change) => {
      if ('read' in body) (body.read ? letRead : keepUnread)(tickets.map((ticket) => ticket.id));
      const ids = tickets.map((ticket) => ticket.id);
      const results = await send('/conversations/bulk', ids, (part) => ({ ids: part, ...body }));
      const worked = results.filter((result) => result.ok);
      const changes = results.flatMap((result) => result.undo ?? []);
      const why = reasons(results, tickets);
      const none = worked.length === 0;
      const stays = !none && (done === 'spam' || done === 'trash') && words.stays[done];
      say(
        none ? 'error' : why ? 'warning' : 'success',
        none ? words.failed : words.did[done](words.tickets(worked.length, results.length)),
        {
          description: [why, stays].filter(Boolean).join(' ') || undefined,
          // Long enough to read why, and to think better of it.
          duration: why ? 12_000 : 8000,
          action:
            changes.length > 0
              ? {
                  label: strings.common.undo,
                  onClick: (event) => {
                    // Otherwise Sonner removes this toast 200 ms later, taking Undone down with it.
                    event.preventDefault();
                    if (!undo.isPending) undo.mutate({ changes, tickets });
                  },
                }
              : undefined,
        },
      );
      return results.filter((result) => !result.ok).map((result) => result.id);
    },
    onError: failed,
  });
  return change;
}

export const setStatus = (status: 'open' | 'closed' | 'spam' | 'trash') => ({
  actions: [{ type: 'set_status', status }],
});
