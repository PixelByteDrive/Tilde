import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { useEffect, useState } from 'react';
import { api } from './api';
import { Drawer } from './Drawer';
import { Ticket } from './Ticket';

const fromHash = () => Number(location.hash.slice(1)) || null;

const SHORTCUTS = [
  ['j / k', 'Next / previous ticket'],
  ['r / n', 'Write a reply / a note'],
  ['⌘ or Ctrl + Enter', 'Send'],
  ['c', 'Claim'],
  ['a', 'Assign'],
  ['s', 'Snooze'],
  ['e', 'Close or reopen'],
  ['/', 'Search'],
  ['Esc', 'Leave a text box or menu'],
];

export function Inbox({ me }: { me: Agent }) {
  const queries = useQueryClient();
  const [selected, setSelected] = useState(fromHash);
  const [help, setHelp] = useState(false);
  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api<{ items: Agent[] }>('/agents'),
  });

  const open = (id: number) => {
    location.hash = String(id);
  };

  useEffect(() => {
    const changed = () => setSelected(fromHash());
    addEventListener('hashchange', changed);
    return () => removeEventListener('hashchange', changed);
  }, []);

  useEffect(() => {
    function pressed(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      const typing = target.matches('input, textarea, select');
      if (event.key === 'Escape') {
        setHelp(false);
        target.blur();
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'j' || event.key === 'k') {
        // The order on screen is the order of travel, whichever groups are open.
        const cards = [...document.querySelectorAll<HTMLElement>('[data-ticket]')];
        const at = cards.findIndex((c) => Number(c.dataset.ticket) === fromHash());
        const next = at < 0 ? 0 : at + (event.key === 'j' ? 1 : -1);
        const card = cards[Math.min(Math.max(next, 0), cards.length - 1)];
        card?.scrollIntoView({ block: 'nearest' });
        if (card) open(Number(card.dataset.ticket));
      } else if (event.key === '/') {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('#search')?.focus();
      } else if (event.key === '?') {
        setHelp((shown) => !shown);
      }
    }
    addEventListener('keydown', pressed);
    return () => removeEventListener('keydown', pressed);
  }, []);

  async function signOut() {
    await api('/auth/logout', {});
    await queries.resetQueries();
  }

  return (
    <div className="inbox">
      <aside className="drawer">
        <header>
          <strong>Tilde</strong>
          <span className="muted">
            {me.name}
            {me.role === 'admin' && ' · admin'}
          </span>
          <button className="quiet" onClick={signOut}>
            Sign out
          </button>
        </header>
        <Drawer selected={selected} onOpen={open} />
        <button className="quiet" onClick={() => setHelp(!help)}>
          Keyboard shortcuts (?)
        </button>
      </aside>
      {selected ? (
        <Ticket key={selected} id={selected} me={me} agents={agents.data?.items ?? []} />
      ) : (
        <main className="empty">Pick a ticket, or press j.</main>
      )}
      {help && (
        <div className="overlay" role="dialog" aria-label="Keyboard shortcuts">
          <dl>
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys}>
                <dt>
                  <kbd>{keys}</kbd>
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
