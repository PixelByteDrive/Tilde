import type { Card } from '@tilde/shared';
import { AlarmClockIcon, CheckIcon, RotateCcwIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { strings } from '@tilde/shared/strings';
import { useCan } from './access';
import { api, useChange } from './api';
import { SNOOZES } from './snooze';

/** A change to a ticket from a list, where the only room for an error is a toast. */
export const useCardAction = (card: Card) =>
  useChange(
    (action: Record<string, unknown>) =>
      api(`/conversations/${card.id}/actions`, { actions: [action] }),
    (error) => toast.error(strings.card.changeFailed(card.subject), { description: error.message }),
  );

/** Snooze and resolve without opening the ticket. Shown on hover, or with the keyboard. */
export function CardActions({ card }: { card: Card }) {
  const act = useCardAction(card);
  const can = useCan();
  const away = card.status === 'spam' || card.status === 'trash';
  const canSnooze = !away && can('tickets.status');
  const canToggle = can(away ? 'tickets.discard' : 'tickets.status');
  if (!canSnooze && !canToggle) return null;
  const closed = card.status === 'closed';
  const resolve = closed || away ? strings.ticket.reopen : strings.ticket.resolve;
  return (
    <span className="absolute top-1 right-1 hidden gap-1 rounded-md bg-sidebar-accent group-focus-within/menu-item:flex group-hover/menu-item:flex has-data-[state=open]:flex">
      {canSnooze && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              quiet
              aria-label={strings.card.snoozeTicket}
              title={strings.card.snooze}
            >
              <AlarmClockIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-36">
            <DropdownMenuGroup>
              {SNOOZES.map(({ label, minutes }) => (
                <DropdownMenuItem
                  key={label}
                  onSelect={() => act.mutate({ type: 'snooze', minutes: minutes() })}
                >
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {canToggle && (
        <Button
          variant="ghost"
          size="xs"
          quiet
          aria-label={closed || away ? strings.card.reopenTicket : strings.card.resolveTicket}
          onClick={() =>
            act.mutate({ type: 'set_status', status: closed || away ? 'open' : 'closed' })
          }
        >
          {closed || away ? (
            <RotateCcwIcon data-icon="inline-start" />
          ) : (
            <CheckIcon data-icon="inline-start" />
          )}
          {resolve}
        </Button>
      )}
    </span>
  );
}
