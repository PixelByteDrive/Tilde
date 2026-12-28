import { useQuery } from '@tanstack/react-query';
import type { Agent, Card } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import { useState, type ReactElement } from 'react';
import {
  ContextMenuCheckboxItem,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from '@/components/ui/context-menu';
import { api } from './api';
import { assignChoices } from './assign';
import { useCardAction } from './CardActions';
import { copy } from './lib/copy';
import { canMerge, MergeTicket } from './MergeTicket';
import { RightClick } from './RightClick';
import { SNOOZES } from './snooze';

interface Props {
  card: Card;
  me: Agent;
}

function Items({ card, me, onMerge }: Props & { onMerge: () => void }) {
  const act = useCardAction(card);
  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api<{ items: Agent[] }>('/agents'),
  });
  const set = (status: string) => () => act.mutate({ type: 'set_status', status });
  const active = card.status === 'open' || card.status === 'snoozed';
  const link = `#${card.id}`;

  return (
    <>
      <ContextMenuGroup>
        {!card.assigneeIds.includes(me.id) && (
          <ContextMenuItem onSelect={() => act.mutate({ type: 'add_assignee', agentId: me.id })}>
            {strings.ticket.claim}
          </ContextMenuItem>
        )}
        <ContextMenuSub>
          <ContextMenuSubTrigger>{strings.ticket.assign}</ContextMenuSubTrigger>
          <ContextMenuSubContent className="min-w-36">
            <ContextMenuGroup>
              {assignChoices(agents.data?.items ?? [], card.assigneeIds).map(
                ({ agent, checked, action }) => (
                  <ContextMenuCheckboxItem
                    key={agent.id}
                    checked={checked}
                    onSelect={() => act.mutate(action)}
                  >
                    {agent.name}
                  </ContextMenuCheckboxItem>
                ),
              )}
            </ContextMenuGroup>
            {card.assigneeIds.length > 0 && (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => act.mutate({ type: 'assign', assigneeId: null })}>
                  {strings.ticket.unassignEveryone}
                </ContextMenuItem>
              </>
            )}
          </ContextMenuSubContent>
        </ContextMenuSub>
        {active && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>{strings.ticket.snooze}</ContextMenuSubTrigger>
            <ContextMenuSubContent className="min-w-36">
              <ContextMenuGroup>
                {SNOOZES.map(({ label, minutes }) => (
                  <ContextMenuItem
                    key={label}
                    onSelect={() => act.mutate({ type: 'snooze', minutes: minutes() })}
                  >
                    {label}
                  </ContextMenuItem>
                ))}
              </ContextMenuGroup>
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {active && (
          <ContextMenuItem onSelect={set('closed')}>{strings.ticket.resolve}</ContextMenuItem>
        )}
        {(card.status === 'closed' || card.status === 'trash') && (
          <ContextMenuItem onSelect={set('open')}>{strings.ticket.reopen}</ContextMenuItem>
        )}
        {canMerge(card) && (
          <ContextMenuItem onSelect={onMerge}>{strings.ticket.merge}</ContextMenuItem>
        )}
        {card.status === 'spam' ? (
          <ContextMenuItem onSelect={set('open')}>{strings.ticket.notSpam}</ContextMenuItem>
        ) : (
          card.status !== 'trash' && (
            <ContextMenuItem onSelect={set('spam')}>{strings.ticket.spam}</ContextMenuItem>
          )
        )}
        {card.needsReview && (
          <ContextMenuItem onSelect={() => act.mutate({ type: 'mark_checked' })}>
            {strings.ticket.markChecked}
          </ContextMenuItem>
        )}
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ContextMenuItem asChild>
          <a href={link} target="_blank" rel="noreferrer">
            {strings.card.openInNewTab}
          </a>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void copy(new URL(link, location.href).href)}>
          {strings.copy.link}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void copy(card.customerEmail)}>
          {strings.copy.email}
        </ContextMenuItem>
      </ContextMenuGroup>
    </>
  );
}

/** What can be done to a ticket from a list, on right-click or a long press. */
export function TicketMenu({ children, ...props }: Props & { children: ReactElement }) {
  const [merging, setMerging] = useState(false);
  return (
    <>
      <RightClick touch menu={<Items {...props} onMerge={() => setMerging(true)} />}>
        {children}
      </RightClick>
      {merging && <MergeTicket id={props.card.id} onClose={() => setMerging(false)} />}
    </>
  );
}
