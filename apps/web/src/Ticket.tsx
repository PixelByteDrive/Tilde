import { useQuery } from '@tanstack/react-query';
import type { Agent, Conversation, Message, Page } from '@tilde/shared';
import { CheckIcon, ChevronDownIcon, RotateCcwIcon } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { useShortcuts } from '@/lib/keys';
import { strings } from '@tilde/shared/strings';
import { useCan } from './access';
import { api, useChange } from './api';
import { useMe } from './me';
import { assignChoices } from './assign';
import { setStatus, useBulk } from './bulk';
import { Composer } from './Composer';
import { useForward } from './forwarding';
import { canMerge, MergeTicket, useReplacement } from './MergeTicket';
import { MessageView } from './MessageView';
import { PersonLink } from './PersonLink';
import { Problem } from './Problem';
import { useSelection } from './selection';
import { ShortcutMenu } from './ShortcutMenu';
import { SNOOZES } from './snooze';
import { SplitTicket } from './SplitTicket';
import { StageBadge } from './stage';
import { letRead, useKeptUnread } from './unread';
import { CustomerPanel, CustomerSheet } from './CustomerPanel';

async function allMessages(id: number) {
  const messages: Message[] = [];
  let cursor: string | null = null;
  do {
    const page: Page<Message> = await api(
      `/conversations/${id}/messages?limit=200${cursor ? `&cursor=${cursor}` : ''}`,
    );
    messages.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return messages;
}

function Waiting() {
  return (
    <div className="flex flex-col gap-3 p-4" role="status" aria-label={strings.common.loading}>
      <Skeleton className="h-28 rounded-xl" />
      <Skeleton className="ml-[8%] h-20 rounded-xl" />
      <Skeleton className="h-28 rounded-xl" />
    </div>
  );
}

export function Ticket({ id, me, agents }: { id: number; me: Agent; agents: Agent[] }) {
  const can = useCan();
  const canAssign = can('tickets.assign');
  const canStatus = can('tickets.status');
  const canDiscard = can('tickets.discard');
  const canEdit = can('tickets.edit');
  const canMergeTickets = can('tickets.merge');
  const canReply = can('tickets.reply');
  const conversation = useQuery({
    queryKey: ['conversation', id],
    queryFn: () => api<Conversation>(`/conversations/${id}`),
  });
  const messages = useQuery({ queryKey: ['messages', id], queryFn: () => allMessages(id) });
  const act = useChange((action: Record<string, unknown>) =>
    api(`/conversations/${id}/actions`, { actions: [action] }),
  );
  const read = useChange((messageId: number) => api(`/conversations/${id}/read`, { messageId }));
  const retry = useChange((messageId: number) => api(`/messages/${messageId}/retry`, {}));
  const approve = useChange((messageId: number) => api(`/messages/${messageId}/approve`, {}));
  const discard = useChange((messageId: number) =>
    api(`/messages/${messageId}/suggestion`, undefined, 'DELETE'),
  );
  const suggest = useChange(() => api(`/conversations/${id}/suggestions`, {}));
  const drafting = useMe().data?.drafting;

  const latest = messages.data?.at(-1)?.id;
  const { mutate: markRead } = read;
  // Opening it reads it. After that, someone can mark it as unread and leave it on screen.
  useEffect(() => letRead([id]), [id]);
  const keptUnread = useKeptUnread(id);
  useEffect(() => {
    if (latest && !keptUnread) markRead(latest);
  }, [latest, keptUnread, markRead]);

  const ticket = useReplacement(conversation.data);
  const [merging, setMerging] = useState(false);
  /** The message to begin with, or 0 for none. */
  const [splitting, setSplitting] = useState<number>();
  const closed = ticket?.status === 'closed';
  const claim = () => act.mutate({ type: 'add_assignee', agentId: me.id });
  /** In spam or the trash, which it has to leave before anything else. */
  const away = ticket?.status === 'spam' || ticket?.status === 'trash' ? ticket.status : undefined;
  const canToggle = away ? canDiscard : canStatus;
  const bulk = useBulk();
  const move = (done: 'open' | 'spam' | 'trash') =>
    ticket && bulk.mutate({ tickets: [ticket], body: setStatus(done), done });
  const markUnread = () =>
    ticket && bulk.mutate({ tickets: [ticket], body: { read: false }, done: 'unread' });
  const toggle = () =>
    away ? move('open') : act.mutate({ type: 'set_status', status: closed ? 'open' : 'closed' });

  const forward = useForward(id);
  const startForward = (messageId?: number) => !forward.isPending && forward.mutate(messageId);
  /** Notes stay with the team, and what was not sent is no part of the conversation. */
  const sent = messages.data?.filter(
    (m) => m.direction !== 'note' && m.sentStatus !== 'failed' && m.sentStatus !== 'draft',
  );
  /** What has been said, without a suggestion waiting to be. */
  const thread = messages.data?.filter((m) => m.sentStatus !== 'draft') ?? [];
  const last = sent?.at(-1)?.id;

  // While tickets are selected in the list, the keys are for those.
  const selecting = useSelection().selected.length > 0;
  useShortcuts(
    ticket && !selecting
      ? {
          ...(canAssign && { c: claim }),
          ...(canToggle && { e: toggle }),
          ...(canReply && { f: () => last && startForward(last) }),
          ...(canDiscard && { t: () => move(ticket.status === 'trash' ? 'open' : 'trash') }),
          u: markUnread,
        }
      : {},
  );

  if (!ticket) {
    if (!conversation.error) {
      return (
        <div className="flex-1">
          <header className="px-4 py-3">
            <Skeleton className="h-7 w-1/2" />
          </header>
          <Waiting />
        </div>
      );
    }
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{strings.ticket.cannotOpen}</EmptyTitle>
          <EmptyDescription>{conversation.error.message}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const names = new Map(agents.map((a) => [a.id, a.name]));
  const teammate = (agentId: number | null) => {
    const name = names.get(agentId ?? 0);
    return name ? (
      <PersonLink kind="agent" id={agentId!}>
        {name}
      </PersonLink>
    ) : null;
  };

  return (
    <>
      <section className="flex min-w-0 flex-1 flex-col" aria-label={strings.ticket.label}>
        <header className="grid gap-2 px-4 py-3">
          <h2 className="text-lg leading-[1.45] font-semibold break-words">{ticket.subject}</h2>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
              data-testid="ticket-state"
            >
              <StageBadge status={ticket.status} stage={ticket.stage} />
              {ticket.snoozedUntil && (
                <span>
                  {strings.ticket.snoozedUntil(new Date(ticket.snoozedUntil).toLocaleString())}
                </span>
              )}
              <span>
                {ticket.assigneeIds.map((a, index) => (
                  <Fragment key={a}>
                    {index > 0 && ', '}
                    {teammate(a)}
                  </Fragment>
                ))}
                {ticket.assigneeIds.length === 0 && strings.drawer.unclaimed}
              </span>
              {away && <span>{strings.ticket.staysAway[away]}</span>}
              {ticket.needsReview && (
                <>
                  <Badge variant="destructive">{strings.ticket.checkThreading}</Badge>
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={act.isPending}
                      onClick={() => act.mutate({ type: 'mark_checked' })}
                    >
                      {strings.ticket.markChecked}
                    </Button>
                  )}
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {canAssign && !ticket.assigneeIds.includes(me.id) && (
                <Button size="sm" onClick={claim}>
                  {strings.ticket.claim}
                </Button>
              )}
              {canAssign && (
                <ShortcutMenu
                  label={strings.ticket.assign}
                  shortcut={selecting ? undefined : 'a'}
                  options={[
                    ...assignChoices(agents, ticket.assigneeIds).map(
                      ({ agent, checked, action }) => ({
                        label: agent.name,
                        checked,
                        choose: () => act.mutate(action),
                      }),
                    ),
                    {
                      label: strings.ticket.unassignEveryone,
                      choose: () => act.mutate({ type: 'assign', assigneeId: null }),
                    },
                  ]}
                />
              )}
              {canStatus && (
                <ShortcutMenu
                  label={strings.ticket.snooze}
                  shortcut={selecting ? undefined : 's'}
                  options={SNOOZES.map(({ label, minutes }) => ({
                    label,
                    choose: () => act.mutate({ type: 'snooze', minutes: minutes() }),
                  }))}
                />
              )}
              <ButtonGroup>
                {canToggle && (
                  <Button variant="outline" size="sm" onClick={toggle}>
                    {closed || away ? (
                      <RotateCcwIcon data-icon="inline-start" />
                    ) : (
                      <CheckIcon data-icon="inline-start" />
                    )}
                    {away
                      ? away === 'spam'
                        ? strings.ticket.notSpam
                        : strings.ticket.restore
                      : closed
                        ? strings.ticket.reopen
                        : strings.ticket.resolve}
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label={strings.ticket.moreActions}
                    >
                      <ChevronDownIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-auto">
                    {((canMergeTickets && canMerge(ticket)) || (canReply && !!last)) && (
                      <>
                        <DropdownMenuGroup>
                          {canMergeTickets && canMerge(ticket) && (
                            <>
                              <DropdownMenuItem onSelect={() => setMerging(true)}>
                                {strings.ticket.merge}
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setSplitting(0)}>
                                {strings.ticket.split}
                              </DropdownMenuItem>
                            </>
                          )}
                          {canReply && last && (
                            <DropdownMenuItem onSelect={() => startForward(last)}>
                              {strings.forward.last}
                            </DropdownMenuItem>
                          )}
                          {canReply && sent && sent.length > 1 && (
                            <DropdownMenuItem onSelect={() => startForward()}>
                              {strings.forward.conversation}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                      </>
                    )}
                    <DropdownMenuGroup>
                      <DropdownMenuItem onSelect={markUnread}>
                        {strings.ticket.markUnread}
                      </DropdownMenuItem>
                      {canDiscard && !away && (
                        <DropdownMenuItem onSelect={() => move('spam')}>
                          {strings.ticket.spam}
                        </DropdownMenuItem>
                      )}
                      {canDiscard && away !== 'trash' && (
                        <DropdownMenuItem onSelect={() => move('trash')}>
                          {strings.ticket.trash}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </ButtonGroup>
              <CustomerSheet ticket={ticket} me={me} />
            </div>
          </div>
          <Problem
            error={act.error ?? retry.error ?? approve.error ?? discard.error ?? suggest.error}
          />
        </header>
        <Separator />
        <div className="min-h-0 flex-1">
          {messages.data ? (
            // Opens at the latest message, and stays there unless scrolled away.
            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
              <MessageScroller>
                <MessageScrollerViewport aria-label={strings.ticket.messages}>
                  <MessageScrollerContent className="gap-2.5 p-4">
                    {messages.data.map((message) => (
                      <MessageScrollerItem key={message.id} messageId={String(message.id)}>
                        <MessageView
                          message={message}
                          onSplit={
                            canMergeTickets &&
                            canMerge(ticket) &&
                            thread.length > 1 &&
                            message.sentStatus !== 'draft'
                              ? () => setSplitting(message.id)
                              : undefined
                          }
                          onRetry={canReply ? () => retry.mutate(message.id) : undefined}
                          onForward={
                            canReply &&
                            message.direction !== 'note' &&
                            message.sentStatus !== 'draft'
                              ? () => startForward(message.id)
                              : undefined
                          }
                          onApprove={
                            canReply && !approve.isPending
                              ? () => approve.mutate(message.id)
                              : undefined
                          }
                          onDiscard={canReply ? () => discard.mutate(message.id) : undefined}
                        />
                      </MessageScrollerItem>
                    ))}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          ) : messages.error ? (
            <div className="p-4">
              <Problem error={messages.error} />
            </div>
          ) : (
            <Waiting />
          )}
        </div>
        {drafting && canReply && (
          <div className="flex justify-end px-4 pt-2">
            <Button
              variant="outline"
              size="xs"
              disabled={suggest.isPending}
              onClick={() => suggest.mutate()}
            >
              {suggest.isPending && <Spinner data-icon="inline-start" />}
              {strings.message.suggest}
            </Button>
          </div>
        )}
        <Composer id={id} replyTo={ticket.replyTo} />
      </section>
      <CustomerPanel ticket={ticket} me={me} />
      {merging && <MergeTicket id={id} onClose={() => setMerging(false)} />}
      {splitting !== undefined && messages.data && (
        <SplitTicket
          ticket={ticket}
          messages={thread}
          first={splitting}
          onClose={() => setSplitting(undefined)}
        />
      )}
    </>
  );
}
