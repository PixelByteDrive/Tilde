import { useQuery } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import {
  AlarmClockIcon,
  BanIcon,
  CheckIcon,
  MailIcon,
  RotateCcwIcon,
  TagIcon,
  Trash2Icon,
  UserPlusIcon,
  XIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { useShortcuts } from '@/lib/keys';
import { useCan } from './access';
import { api } from './api';
import { assignChoices } from './assign';
import { type Done, setStatus, useBulk } from './bulk';
import { useSelection } from './selection';
import { SNOOZES } from './snooze';
import { TagMany } from './TagMany';

const words = strings.bulk;

function Tool({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button variant="ghost" size="icon-sm" quiet aria-label={label} title={label} onClick={onClick}>
      {children}
    </Button>
  );
}

function ToolMenu({
  label,
  icon,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  icon: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" quiet aria-label={label} title={label}>
          {icon}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-auto min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What can be done to every selected ticket at once. Under the lists, so that they stay put. */
export function BulkBar({ me }: { me: Agent }) {
  const can = useCan();
  const { selected, listed, choose } = useSelection();
  const bulk = useBulk();
  const [menu, setMenu] = useState<'assign' | 'snooze'>();
  const [tagging, setTagging] = useState(false);
  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api<{ items: Agent[] }>('/agents'),
    enabled: can('tickets.assign'),
  });

  const count = selected.length;
  const all = (...statuses: string[]) => selected.every((card) => statuses.includes(card.status));
  const reopens = all('closed', 'spam', 'trash');
  const canAssign = can('tickets.assign');
  const canStatus = can('tickets.status');
  const canDiscard = can('tickets.discard');
  const canEdit = can('tickets.edit');
  const canResolve = !reopens
    ? canStatus
    : all('spam', 'trash')
      ? canDiscard
      : all('closed')
        ? canStatus
        : canStatus && canDiscard;
  const clear = () => choose([]);
  const change = (done: Done, body: Parameters<typeof bulk.mutate>[0]['body'], leaves = false) => {
    if (bulk.isPending) return;
    // Those that go elsewhere are done with. Any that could not stay selected, to try again.
    bulk.mutate(
      { tickets: selected, body, done },
      { onSuccess: (failed) => leaves && choose(failed) },
    );
  };
  const act = (done: Done, action: Record<string, unknown>, leaves = false) =>
    change(done, { actions: [action] }, leaves);

  const resolve = () =>
    reopens ? change('open', setStatus('open'), true) : change('closed', setStatus('closed'), true);
  const trash = () => !all('trash') && change('trash', setStatus('trash'), true);
  const unread = () => change('unread', { read: false });

  useShortcuts(
    count === 0
      ? {}
      : {
          ...(canAssign && {
            a: () => setMenu('assign'),
            c: () => act('assigned', { type: 'add_assignee', agentId: me.id }),
          }),
          ...(canStatus && { s: () => setMenu('snooze') }),
          ...(canResolve && { e: resolve }),
          ...(canDiscard && { t: trash }),
          u: unread,
          Escape: clear,
        },
  );

  /** Whoever is on every one of them. Choosing someone else adds them to the rest. */
  const onAll = (selected[0]?.assigneeIds ?? []).filter((id) =>
    selected.every((card) => card.assigneeIds.includes(id)),
  );

  return (
    <>
      <p role="status" className="sr-only">
        {count > 0 && words.selected(count)}
      </p>
      {count > 0 && (
        <section
          aria-label={words.label}
          className="grid shrink-0 gap-1 rounded-lg border bg-card p-1.5"
        >
          <div className="flex items-center gap-1 pl-1.5 text-sm">
            <span className="font-medium tabular-nums">{words.selected(count)}</span>
            {bulk.isPending && <Spinner />}
            <span className="flex-1" />
            {count < listed.length && (
              <Button
                variant="ghost"
                size="xs"
                quiet
                onClick={() => choose(listed.map((card) => card.id))}
              >
                {words.selectAll(listed.length)}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              quiet
              aria-label={words.clear}
              title={words.clear}
              onClick={clear}
            >
              <XIcon />
            </Button>
          </div>
          <fieldset
            disabled={bulk.isPending}
            className="flex flex-wrap justify-between gap-x-0.5"
            aria-label={words.actions}
          >
            {canAssign && (
              <ToolMenu
                label={strings.ticket.assign}
                icon={<UserPlusIcon />}
                open={menu === 'assign'}
                onOpenChange={(open) => setMenu(open ? 'assign' : undefined)}
              >
                <DropdownMenuGroup>
                  {assignChoices(agents.data?.items ?? [], onAll).map(
                    ({ agent, checked, action }) => (
                      <DropdownMenuCheckboxItem
                        key={agent.id}
                        checked={checked}
                        onSelect={() => act(checked ? 'unassigned' : 'assigned', action)}
                      >
                        {agent.name}
                      </DropdownMenuCheckboxItem>
                    ),
                  )}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onSelect={() => act('unassigned', { type: 'assign', assigneeId: null })}
                  >
                    {strings.ticket.unassignEveryone}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </ToolMenu>
            )}
            {canStatus && (
              <ToolMenu
                label={strings.ticket.snooze}
                icon={<AlarmClockIcon />}
                open={menu === 'snooze'}
                onOpenChange={(open) => setMenu(open ? 'snooze' : undefined)}
              >
                <DropdownMenuGroup>
                  {SNOOZES.map(({ label, minutes }) => (
                    <DropdownMenuItem
                      key={label}
                      onSelect={() => act('snoozed', { type: 'snooze', minutes: minutes() }, true)}
                    >
                      {label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </ToolMenu>
            )}
            {canResolve && (
              <Tool
                label={
                  !reopens
                    ? strings.ticket.resolve
                    : all('closed')
                      ? strings.ticket.reopen
                      : strings.ticket.restore
                }
                onClick={resolve}
              >
                {reopens ? <RotateCcwIcon /> : <CheckIcon />}
              </Tool>
            )}
            {canEdit && (
              <Tool label={words.tag} onClick={() => setTagging(true)}>
                <TagIcon />
              </Tool>
            )}
            <ToolMenu label={words.readOrUnread} icon={<MailIcon />}>
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => change('read', { read: true })}>
                  {strings.ticket.markRead}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={unread}>{strings.ticket.markUnread}</DropdownMenuItem>
              </DropdownMenuGroup>
            </ToolMenu>
            {canDiscard && !all('spam', 'trash') && (
              <Tool
                label={strings.ticket.spam}
                onClick={() => change('spam', setStatus('spam'), true)}
              >
                <BanIcon />
              </Tool>
            )}
            {canDiscard && !all('trash') && (
              <Tool label={strings.ticket.trash} onClick={trash}>
                <Trash2Icon />
              </Tool>
            )}
          </fieldset>
        </section>
      )}
      {tagging && (
        <TagMany
          count={count}
          work={(done, action) =>
            bulk.mutateAsync({ tickets: selected, body: { actions: [action] }, done })
          }
          onClose={() => setTagging(false)}
        />
      )}
    </>
  );
}
