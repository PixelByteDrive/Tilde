import type { Card } from '@tilde/shared';
import { AlarmClockIcon, CheckIcon, RotateCcwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api, useChange } from './api';
import { SNOOZES } from './snooze';

/** No background of their own until pointed at. */
const QUIET = 'text-muted-foreground hover:bg-background hover:text-foreground';

/** Snooze and resolve without opening the ticket. Shown on hover, or with the keyboard. */
export function CardActions({ card }: { card: Card }) {
  const act = useChange((action: Record<string, unknown>) =>
    api(`/conversations/${card.id}/actions`, { actions: [action] }),
  );
  const closed = card.status === 'closed';
  const resolve = closed ? 'Reopen' : 'Resolve';
  return (
    <span className="absolute top-1 right-1 hidden gap-1 rounded-md bg-sidebar-accent group-focus-within/menu-item:flex group-hover/menu-item:flex has-data-[state=open]:flex">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            className={QUIET}
            aria-label="Snooze ticket"
            title="Snooze"
          >
            <AlarmClockIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-36">
          {SNOOZES.map(({ label, minutes }) => (
            <DropdownMenuItem
              key={label}
              onSelect={() => act.mutate({ type: 'snooze', minutes: minutes() })}
            >
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="ghost"
        size="xs"
        className={QUIET}
        aria-label={`${resolve} ticket`}
        onClick={() => act.mutate({ type: 'set_status', status: closed ? 'open' : 'closed' })}
      >
        {closed ? (
          <RotateCcwIcon data-icon="inline-start" />
        ) : (
          <CheckIcon data-icon="inline-start" />
        )}
        {resolve}
      </Button>
    </span>
  );
}
