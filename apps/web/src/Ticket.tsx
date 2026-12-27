import { useQuery } from '@tanstack/react-query';
import type { Agent, Conversation, Message, Page } from '@tilde/shared';
import { CheckIcon, ChevronDownIcon, RotateCcwIcon } from 'lucide-react';
import { useEffect } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useShortcuts } from '@/lib/keys';
import { api, useChange } from './api';
import { Composer } from './Composer';
import { MessageView } from './MessageView';
import { ShortcutMenu } from './ShortcutMenu';
import { CustomerPanel } from './CustomerPanel';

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

/** Minutes from now until 9 in the morning, `days` from today. */
function untilMorning(days: number) {
  const then = new Date();
  then.setDate(then.getDate() + days);
  then.setHours(9, 0, 0, 0);
  return Math.ceil((then.getTime() - Date.now()) / 60_000);
}

export function Ticket({ id, me, agents }: { id: number; me: Agent; agents: Agent[] }) {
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

  const latest = messages.data?.at(-1)?.id;
  const { mutate: markRead } = read;
  useEffect(() => {
    if (latest) markRead(latest);
  }, [latest, markRead]);

  const ticket = conversation.data;
  const closed = ticket?.status === 'closed';
  const claim = () => act.mutate({ type: 'assign', assigneeId: me.id });
  const toggle = () => act.mutate({ type: 'set_status', status: closed ? 'open' : 'closed' });

  useShortcuts(ticket ? { c: claim, e: toggle } : {});

  if (!ticket) {
    return (
      <p className="m-auto text-muted-foreground">{conversation.error?.message ?? 'Loading…'}</p>
    );
  }
  const names = new Map(agents.map((a) => [a.id, a.name]));
  const failure = act.error ?? retry.error;
  const set = (status: string) => act.mutate({ type: 'set_status', status });

  return (
    <>
      <section className="flex min-w-0 flex-1 flex-col" aria-label="Ticket">
        <header className="grid gap-2 border-b px-4 py-3">
          <h2 className="pr-8 text-lg font-semibold">{ticket.subject}</h2>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
              data-testid="ticket-state"
            >
              <Badge variant="outline" className="capitalize">
                {ticket.status}
              </Badge>
              {ticket.snoozedUntil && (
                <span>snoozed until {new Date(ticket.snoozedUntil).toLocaleString()}</span>
              )}
              <span>{ticket.assigneeId ? names.get(ticket.assigneeId) : 'Unclaimed'}</span>
              {ticket.needsReview && <Badge variant="destructive">check the threading</Badge>}
            </p>
            <div className="flex flex-wrap gap-2">
              {ticket.assigneeId !== me.id && (
                <Button size="sm" onClick={claim}>
                  Claim
                </Button>
              )}
              <ShortcutMenu
                label="Assign"
                shortcut="a"
                options={[
                  ...agents.map((agent) => ({
                    label: agent.name,
                    choose: () => act.mutate({ type: 'assign', assigneeId: agent.id }),
                  })),
                  {
                    label: 'Unassign',
                    choose: () => act.mutate({ type: 'assign', assigneeId: null }),
                  },
                ]}
              />
              <ShortcutMenu
                label="Snooze"
                shortcut="s"
                options={[
                  { label: '3 hours', choose: () => act.mutate({ type: 'snooze', minutes: 180 }) },
                  {
                    label: 'Tomorrow',
                    choose: () => act.mutate({ type: 'snooze', minutes: untilMorning(1) }),
                  },
                  {
                    label: 'Next week',
                    choose: () => act.mutate({ type: 'snooze', minutes: untilMorning(7) }),
                  },
                ]}
              />
              <ButtonGroup>
                <Button variant="outline" size="sm" onClick={toggle}>
                  {closed ? <RotateCcwIcon /> : <CheckIcon />}
                  {closed ? 'Reopen' : 'Resolve'}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon-sm" aria-label="More actions">
                      <ChevronDownIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-36">
                    <DropdownMenuItem
                      onSelect={() => set(ticket.status === 'spam' ? 'open' : 'spam')}
                    >
                      {ticket.status === 'spam' ? 'Not spam' : 'Spam'}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </ButtonGroup>
            </div>
          </div>
          {failure && (
            <Alert variant="destructive">
              <AlertDescription>{failure.message}</AlertDescription>
            </Alert>
          )}
        </header>
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
          {messages.data?.map((message) => (
            <MessageView
              key={message.id}
              message={message}
              author={
                message.direction === 'inbound'
                  ? (ticket.customer.name ?? ticket.customer.primaryEmail)
                  : (names.get(message.authorAgentId ?? 0) ?? 'Automatic or other mail app')
              }
              onRetry={() => retry.mutate(message.id)}
            />
          ))}
          {messages.error && <p className="text-destructive">{messages.error.message}</p>}
        </div>
        <Composer id={id} to={ticket.customer.primaryEmail} />
      </section>
      <CustomerPanel ticket={ticket} />
    </>
  );
}
