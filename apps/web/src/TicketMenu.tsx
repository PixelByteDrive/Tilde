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
import { useAdmin, useCan } from './access';
import { api } from './api';
import { assignChoices } from './assign';
import { setStatus, useBulk } from './bulk';
import { useCardAction } from './CardActions';
import { FilterSender } from './FilterSender';
import { copy } from './lib/copy';
import { canMerge, MergeTicket } from './MergeTicket';
import { RightClick } from './RightClick';
import { SNOOZES } from './snooze';

interface Props {
  card: Card;
  me: Agent;
  /** Left out where tickets cannot be selected. The way to start on a phone. */
  onSelect?: () => void;
}

type Asks = { onMerge: () => void; onFilter: () => void };

function Items({ card, me, onSelect, onMerge, onFilter }: Props & Asks) {
  const admin = useAdmin();
  const act = useCardAction(card);
  const can = useCan();
  const bulk = useBulk();
  /** Said out loud, with a way back, because the ticket leaves the list. */
  const move = (done: 'spam' | 'trash' | 'open') => () =>
    bulk.mutate({ tickets: [card], body: setStatus(done), done });
  const read = card.unread;
  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api<{ items: Agent[] }>('/agents'),
    enabled: can('tickets.assign'),
  });
  const set = (status: string) => () => act.mutate({ type: 'set_status', status });
  const active = card.status === 'open' || card.status === 'snoozed';
  const link = `#${card.id}`;

  return (
    <>
      <ContextMenuGroup>
        {can('tickets.assign') && !card.assigneeIds.includes(me.id) && (
          <ContextMenuItem onSelect={() => act.mutate({ type: 'add_assignee', agentId: me.id })}>
            {strings.ticket.claim}
          </ContextMenuItem>
        )}
        {can('tickets.assign') && (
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
                  <ContextMenuItem
                    onSelect={() => act.mutate({ type: 'assign', assigneeId: null })}
                  >
                    {strings.ticket.unassignEveryone}
                  </ContextMenuItem>
                </>
              )}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {can('tickets.status') && active && (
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
        {can('tickets.status') && active && (
          <ContextMenuItem onSelect={set('closed')}>{strings.ticket.resolve}</ContextMenuItem>
        )}
        {can('tickets.status') && card.status === 'closed' && (
          <ContextMenuItem onSelect={set('open')}>{strings.ticket.reopen}</ContextMenuItem>
        )}
        <ContextMenuItem
          onSelect={() =>
            bulk.mutate({ tickets: [card], body: { read }, done: read ? 'read' : 'unread' })
          }
        >
          {read ? strings.ticket.markRead : strings.ticket.markUnread}
        </ContextMenuItem>
        {can('tickets.merge') && canMerge(card) && (
          <ContextMenuItem onSelect={onMerge}>{strings.ticket.merge}</ContextMenuItem>
        )}
        {can('tickets.discard') &&
          (card.status === 'spam' ? (
            <ContextMenuItem onSelect={move('open')}>{strings.ticket.notSpam}</ContextMenuItem>
          ) : (
            card.status !== 'trash' && (
              <ContextMenuItem onSelect={move('spam')}>{strings.ticket.spam}</ContextMenuItem>
            )
          ))}
        {can('tickets.discard') &&
          (card.status === 'trash' ? (
            <ContextMenuItem onSelect={move('open')}>{strings.ticket.restore}</ContextMenuItem>
          ) : (
            <ContextMenuItem onSelect={move('trash')}>{strings.ticket.trash}</ContextMenuItem>
          ))}
        {can('tickets.edit') && card.needsReview && (
          <ContextMenuItem onSelect={() => act.mutate({ type: 'mark_checked' })}>
            {strings.ticket.markChecked}
          </ContextMenuItem>
        )}
        {admin && <ContextMenuItem onSelect={onFilter}>{strings.filtering.sender}</ContextMenuItem>}
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        {onSelect && <ContextMenuItem onSelect={onSelect}>{strings.card.select}</ContextMenuItem>}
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
  const [filtering, setFiltering] = useState(false);
  return (
    <>
      <RightClick
        touch
        menu={
          <Items {...props} onMerge={() => setMerging(true)} onFilter={() => setFiltering(true)} />
        }
      >
        {children}
      </RightClick>
      {merging && <MergeTicket id={props.card.id} onClose={() => setMerging(false)} />}
      {filtering && (
        <FilterSender sender={props.card.customerEmail} onClose={() => setFiltering(false)} />
      )}
    </>
  );
}
