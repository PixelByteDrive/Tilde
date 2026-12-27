import { useQuery } from '@tanstack/react-query';
import type { Agent, Conversation, Message, Page } from '@tilde/shared';
import { useEffect } from 'react';
import { api, useChange } from './api';
import { Composer } from './Composer';
import { Menu } from './Menu';
import { MessageView } from './MessageView';
import { Sidebar } from './Sidebar';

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

  useEffect(() => {
    function pressed(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (target.matches('input, textarea, select') || event.metaKey || event.ctrlKey) return;
      if (event.key === 'c') claim();
      if (event.key === 'e') toggle();
    }
    addEventListener('keydown', pressed);
    return () => removeEventListener('keydown', pressed);
  });

  if (!ticket) {
    return <main className="empty">{conversation.error?.message ?? 'Loading…'}</main>;
  }
  const names = new Map(agents.map((a) => [a.id, a.name]));
  const failure = act.error ?? retry.error;

  return (
    <>
      <main className="ticket">
        <header>
          <h2>{ticket.subject}</h2>
          <p className="muted">
            {ticket.status}
            {ticket.snoozedUntil && ` until ${new Date(ticket.snoozedUntil).toLocaleString()}`}
            {' · '}
            {ticket.assigneeId ? names.get(ticket.assigneeId) : 'unclaimed'}
            {ticket.needsReview && ' · check this is threaded correctly'}
          </p>
          <div className="actions">
            {ticket.assigneeId !== me.id && <button onClick={claim}>Claim</button>}
            <Menu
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
            <Menu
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
            <button onClick={toggle}>{closed ? 'Reopen' : 'Close'}</button>
            {ticket.status === 'spam' ? (
              <button onClick={() => act.mutate({ type: 'set_status', status: 'open' })}>
                Not spam
              </button>
            ) : (
              <button onClick={() => act.mutate({ type: 'set_status', status: 'spam' })}>
                Spam
              </button>
            )}
          </div>
          {failure && <p className="error">{failure.message}</p>}
        </header>
        <div className="thread">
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
          {messages.error && <p className="error">{messages.error.message}</p>}
        </div>
        <Composer id={id} to={ticket.customer.primaryEmail} />
      </main>
      <Sidebar ticket={ticket} />
    </>
  );
}
