import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { Card, Page, View } from '@tilde/shared';
import { ChevronRightIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInput,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';
import { ago, api } from './api';

interface Props {
  selected: number | null;
  onOpen: (id: number) => void;
}

/** What the built-in views are called here. The API keeps its own names for them. */
const TITLES: Record<string, string> = { Mine: 'My tickets', Teammates: 'Other tickets' };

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
    <SidebarMenu>
      {cards.map((card) => (
        <SidebarMenuItem key={card.id}>
          <SidebarMenuButton
            data-ticket={card.id}
            isActive={card.id === selected}
            aria-current={card.id === selected}
            className="h-auto flex-col items-stretch gap-0.5 py-2"
            onClick={() => onOpen(card.id)}
          >
            <span className="flex justify-between gap-2 text-xs text-muted-foreground">
              <span className="truncate">
                {card.customerName ? (
                  <>
                    {card.customerName} <span className="font-light">({card.customerEmail})</span>
                  </>
                ) : (
                  card.customerEmail
                )}
              </span>
              <span>{ago(card.activity)}</span>
            </span>
            <span className="flex items-center gap-1.5">
              {card.unread && (
                <span
                  className="size-2 shrink-0 rounded-full bg-blue-500"
                  role="img"
                  aria-label="Unread"
                />
              )}
              <span className={`truncate ${card.unread ? 'font-semibold' : ''}`}>
                {card.subject}
              </span>
            </span>
            <span className="text-xs text-muted-foreground">
              {card.assigneeName ?? 'Unclaimed'}
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
      {list.isSuccess && cards.length === 0 && (
        <li className="px-2 py-1 text-xs text-muted-foreground">Nothing here.</li>
      )}
      {list.hasNextPage && (
        <li>
          <Button variant="ghost" size="sm" onClick={() => list.fetchNextPage()}>
            Load more
          </Button>
        </li>
      )}
    </SidebarMenu>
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
      <div className="px-2 pb-1">
        <SidebarInput
          id="search"
          type="search"
          placeholder="Search"
          aria-label="Search tickets"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {search.trim() ? (
        <SidebarGroup>
          <Cards path={`/search?q=${encodeURIComponent(search)}`} {...props} />
        </SidebarGroup>
      ) : (
        views.data?.items.map((view) => {
          const key = view.id === null ? view.name : `saved-${view.id}`;
          const title = view.id === null ? (TITLES[view.name] ?? view.name) : view.name;
          const shown = open[key] ?? (view.name === 'Unclaimed' || view.name === 'Mine');
          const path = view.id
            ? `/conversations?viewId=${view.id}`
            : `/conversations?view=${encodeURIComponent(view.name)}`;
          return (
            <Collapsible key={key} open={shown} onOpenChange={(value) => toggle(key, value)}>
              <SidebarGroup className="py-0" role="region" aria-label={title}>
                <SidebarGroupLabel asChild>
                  <CollapsibleTrigger className="group/trigger w-full gap-1.5 hover:bg-sidebar-accent">
                    {title}
                    <span className="tabular-nums">
                      {view.count}
                      {view.capped && '+'}
                    </span>
                    <ChevronRightIcon className="ml-auto transition-transform group-data-[state=open]/trigger:rotate-90" />
                  </CollapsibleTrigger>
                </SidebarGroupLabel>
                <CollapsibleContent>
                  <SidebarGroupContent>
                    <Cards path={path} {...props} />
                  </SidebarGroupContent>
                </CollapsibleContent>
              </SidebarGroup>
            </Collapsible>
          );
        })
      )}
    </nav>
  );
}
