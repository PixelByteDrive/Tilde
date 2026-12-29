import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { Agent, Card, Page, View } from '@tilde/shared';
import { cn } from 'cn';
import { ChevronRightIcon, SearchIcon, SquarePenIcon } from 'lucide-react';
import { useContext, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Empty, EmptyDescription, EmptyHeader } from '@/components/ui/empty';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from '@/components/ui/sidebar';
import { Spinner } from '@/components/ui/spinner';
import { strings } from '@tilde/shared/strings';
import { useCan } from './access';
import { ago, api } from './api';
import { BulkBar } from './BulkBar';
import { CardActions } from './CardActions';
import { ComposeContext } from './forwarding';
import { filtering, filterQuery, FilterMenu, NO_FILTERS } from './Filters';
import { uuid } from './lib/uuid';
import { NewDrafts } from './NewDrafts';
import { Problem } from './Problem';
import { SaveView, ViewMenu } from './SaveView';
import { useListed, useSelection } from './selection';
import { StageBadge } from './stage';
import { TicketMenu } from './TicketMenu';

interface Props {
  me: Agent;
  selected: number | null;
  onOpen: (id: number) => void;
}

const TITLES: Record<string, string> = strings.drawer.views;

/** Which groups are open is remembered on this device only, and is fine to lose. */
function remembered(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem('groups') ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** Spam and trash: there when looked for, and quiet otherwise. */
const isAway = ({ id, name }: View) => id === null && (name === 'Spam' || name === 'Trash');
/** With those two last, below the saved views. */
const inOrder = (views: View[]) => [
  ...views.filter((view) => !isAway(view)),
  ...views.filter(isAway),
];

function Waiting() {
  return [1, 2, 3].map((n) => (
    <li key={n}>
      <SidebarMenuSkeleton />
    </li>
  ));
}

function Cards({ path, me, selected, onOpen }: Props & { path: string }) {
  const list = useInfiniteQuery({
    queryKey: ['list', path],
    queryFn: ({ pageParam }) =>
      api<Page<Card>>(`${path}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor,
  });
  const cards = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
  useListed(cards);
  const { selected: chosen, has, toggle } = useSelection();
  const selecting = chosen.length > 0;
  return (
    <SidebarMenu>
      {cards.map((card) => (
        <TicketMenu
          key={card.id}
          card={card}
          me={me}
          onSelect={() => {
            const button = document.querySelector<HTMLElement>(`nav [data-ticket="${card.id}"]`);
            if (button && !has(card.id)) toggle(button);
          }}
        >
          <SidebarMenuItem>
            <SidebarMenuButton
              data-ticket={card.id}
              isActive={card.id === selected}
              aria-current={card.id === selected}
              className={cn(
                'h-auto flex-col items-stretch gap-0.5 rounded-lg py-2 leading-[1.45] group-data-[state=open]/menu-item:bg-sidebar-accent',
                has(card.id) && 'bg-sidebar-accent/60',
              )}
              // Shift would select the text in between too.
              onMouseDown={(event) => event.shiftKey && event.preventDefault()}
              onClick={(event) => {
                if (event.shiftKey && selecting) toggle(event.currentTarget, true);
                else if (event.metaKey || event.ctrlKey) toggle(event.currentTarget);
                else onOpen(card.id);
              }}
            >
              <span
                className={cn(
                  'flex justify-between gap-2 text-xs text-muted-foreground',
                  // Room for the checkbox.
                  selecting
                    ? 'pl-6'
                    : 'group-focus-within/menu-item:pl-6 group-hover/menu-item:pl-6',
                )}
              >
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
                  <>
                    <span className="size-1.5 shrink-0 rounded-full bg-info" />
                    <span className="sr-only">{strings.drawer.unread}</span>
                  </>
                )}
                <span className={cn('truncate', card.unread && 'font-semibold')}>
                  {card.subject}
                </span>
              </span>
              <span className="flex justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate">
                  {card.assigneeNames.join(', ') || strings.drawer.unclaimed}
                </span>
                <StageBadge status={card.status} stage={card.stage} />
              </span>
            </SidebarMenuButton>
            <Checkbox
              className={cn(
                'absolute top-2 left-2',
                !selecting && 'hidden group-focus-within/menu-item:flex group-hover/menu-item:flex',
              )}
              checked={has(card.id)}
              aria-label={strings.card.selectTicket(card.subject)}
              onMouseDown={(event) => event.shiftKey && event.preventDefault()}
              onClick={(event) => {
                const button =
                  event.currentTarget.parentElement!.querySelector<HTMLElement>('[data-ticket]')!;
                toggle(button, event.shiftKey);
              }}
            />
            {!selecting && <CardActions card={card} />}
          </SidebarMenuItem>
        </TicketMenu>
      ))}
      {list.isSuccess && cards.length === 0 && (
        <li>
          <Empty className="p-3">
            <EmptyHeader>
              <EmptyDescription>{strings.drawer.empty}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </li>
      )}
      {list.isPending && <Waiting />}
      {!list.data && list.error && (
        <li>
          <Problem error={list.error} />
        </li>
      )}
      {list.hasNextPage && (
        <li>
          <Button
            variant="ghost"
            size="sm"
            disabled={list.isFetchingNextPage}
            onClick={() => list.fetchNextPage()}
          >
            {list.isFetchingNextPage && <Spinner data-icon="inline-start" />}
            {strings.drawer.loadMore}
          </Button>
        </li>
      )}
    </SidebarMenu>
  );
}

export function Drawer(props: Props) {
  const can = useCan();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const compose = useContext(ComposeContext);
  const [saving, setSaving] = useState(false);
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
    <nav className="flex min-h-0 flex-1 flex-col gap-1.5">
      <div className="flex shrink-0 items-center gap-1 rounded-lg bg-muted/50 px-1 text-muted-foreground">
        <InputGroup variant="ghost">
          <InputGroupAddon>
            <SearchIcon className="stroke-[1.5]" />
          </InputGroupAddon>
          <InputGroupInput
            id="search"
            type="search"
            placeholder={strings.drawer.search}
            aria-label={strings.drawer.searchTickets}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
        <FilterMenu value={filters} onChange={setFilters} onSave={() => setSaving(true)} />
        {can('tickets.reply') && (
          <Button
            variant="ghost"
            size="icon-sm"
            quiet
            aria-label={strings.drawer.compose}
            title={strings.drawer.compose}
            onClick={() => compose(uuid())}
          >
            <SquarePenIcon />
          </Button>
        )}
      </div>
      {saving && (
        <SaveView
          filters={filters}
          // Shows the new view in place of what it was made from.
          onSaved={(id) => {
            toggle(`saved-${id}`, true);
            setFilters(NO_FILTERS);
          }}
          onClose={() => setSaving(false)}
        />
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto [&>*]:shrink-0">
        <NewDrafts onOpen={compose} />
        {(views.isPending || (!views.data && views.error)) && (
          <SidebarGroup>
            {views.isPending ? (
              <SidebarMenu>
                <Waiting />
              </SidebarMenu>
            ) : (
              <Problem error={views.error} />
            )}
          </SidebarGroup>
        )}
        {/* Searching or filtering shows one flat list in place of the groups. */}
        {search.trim() || filtering(filters) ? (
          <SidebarGroup role="region" aria-label={strings.drawer.results}>
            <Cards
              path={
                search.trim()
                  ? `/search?q=${encodeURIComponent(search)}&${filterQuery(filters)}`
                  : `/conversations?${filterQuery(filters)}`
              }
              {...props}
            />
          </SidebarGroup>
        ) : (
          inOrder(views.data?.items ?? []).map((view) => {
            const key = view.id === null ? view.name : `saved-${view.id}`;
            const title = view.id === null ? (TITLES[view.name] ?? view.name) : view.name;
            const shown = open[key] ?? (view.name === 'Unclaimed' || view.name === 'Mine');
            const path = view.id
              ? `/conversations?viewId=${view.id}`
              : `/conversations?view=${encodeURIComponent(view.name)}`;
            return (
              <Collapsible key={key} open={shown} onOpenChange={(value) => toggle(key, value)}>
                <SidebarGroup className="p-0" role="region" aria-label={title}>
                  <SidebarGroupLabel asChild>
                    <CollapsibleTrigger className="group/trigger w-full gap-1.5 text-muted-foreground hover:bg-sidebar-accent">
                      <span className="truncate">{title}</span>
                      {(view.count > 0 || view.capped) && !isAway(view) && (
                        <span className="tabular-nums">
                          ({view.count}
                          {view.capped && '+'})
                        </span>
                      )}
                      <ChevronRightIcon className="ml-auto stroke-[1.5] transition-transform group-data-[state=open]/trigger:rotate-90" />
                    </CollapsibleTrigger>
                  </SidebarGroupLabel>
                  <ViewMenu view={view} />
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
      </div>
      <BulkBar me={props.me} />
    </nav>
  );
}
