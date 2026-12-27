import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { Card, Page, View } from '@tilde/shared';
import { useState } from 'react';
import { ago, api } from './api';

interface Props {
  selected: number | null;
  onOpen: (id: number) => void;
}

/** Which groups are open is remembered on this device only, and is fine to lose. */
function remembered(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem('groups') ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}

function Cards({ path, selected, onOpen }: Props & { path: string }) {
  const list = useInfiniteQuery({
    queryKey: ['list', path],
    queryFn: ({ pageParam }) =>
      api<Page<Card>>(`${path}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor,
  });
  const cards = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      {cards.map((card) => (
        <button
          key={card.id}
          data-ticket={card.id}
          className={`card${card.unread ? ' unread' : ''}`}
          aria-current={card.id === selected}
          onClick={() => onOpen(card.id)}
        >
          <span className="line muted">
            <span>{card.customerName ?? card.customerEmail}</span>
            <span>{ago(card.activity)}</span>
          </span>
          <span className="subject">
            {card.unread && <span className="dot" role="img" aria-label="Unread" />}
            {card.subject}
          </span>
          <span className="line muted">{card.assigneeName ?? 'unclaimed'}</span>
        </button>
      ))}
      {list.isSuccess && cards.length === 0 && <p className="muted pad">Nothing here.</p>}
      {list.hasNextPage && (
        <button className="quiet" onClick={() => list.fetchNextPage()}>
          Load more
        </button>
      )}
    </>
  );
}

export function Drawer(props: Props) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(remembered);
  const views = useQuery({ queryKey: ['views'], queryFn: () => api<{ items: View[] }>('/views') });

  function toggle(name: string, value: boolean) {
    const next = { ...open, [name]: value };
    setOpen(next);
    try {
      localStorage.setItem('groups', JSON.stringify(next));
    } catch {
      // Private windows may refuse; the choice just is not kept.
    }
  }

  return (
    <nav>
      <input
        id="search"
        type="search"
        placeholder="Search"
        aria-label="Search tickets"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {search.trim() ? (
        <Cards path={`/search?q=${encodeURIComponent(search)}`} {...props} />
      ) : (
        views.data?.items.map((view) => {
          const key = view.id === null ? view.name : `saved-${view.id}`;
          const shown = open[key] ?? (view.name === 'Unclaimed' || view.name === 'Mine');
          const path = view.id
            ? `/conversations?viewId=${view.id}`
            : `/conversations?view=${encodeURIComponent(view.name)}`;
          return (
            <section key={key} aria-label={view.name}>
              <button className="group" aria-expanded={shown} onClick={() => toggle(key, !shown)}>
                <span>{view.name}</span>
                <span>
                  {view.count}
                  {view.capped && '+'} {shown ? '⌄' : '›'}
                </span>
              </button>
              {shown && <Cards path={path} {...props} />}
            </section>
          );
        })
      )}
    </nav>
  );
}
