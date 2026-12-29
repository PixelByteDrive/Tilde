import { useQuery } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Kbd } from '@/components/ui/kbd';
import { CommandIcon, InboxIcon } from 'lucide-react';
import { SidebarInset, SidebarProvider, SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import { useHash } from '@/lib/hash';
import { useShortcuts } from '@/lib/keys';
import { strings } from '@tilde/shared/strings';
import { api } from './api';
import { AppSidebar } from './AppSidebar';
import { Compose } from './Compose';
import { ComposeContext } from './forwarding';
import { Profile, type Person } from './Profile';
import { DRAWER } from './ResizeHandle';
import { currentCard, SelectionProvider, useSelection } from './selection';
import { Ticket } from './Ticket';
import { letRead } from './unread';

const fromHash = () => Number(location.hash.slice(1)) || null;

const SHORTCUTS: [string, ReactNode][] = [
  [strings.shortcuts.nextPrevious, 'j / k'],
  [strings.shortcuts.write, 'r / n'],
  [
    strings.shortcuts.send,
    <>
      {strings.shortcuts.ctrlOr} <CommandIcon aria-label={strings.shortcuts.command} />{' '}
      {strings.shortcuts.plusEnter}
    </>,
  ],
  [strings.shortcuts.claim, 'c'],
  [strings.shortcuts.assign, 'a'],
  [strings.shortcuts.snooze, 's'],
  [strings.shortcuts.resolve, 'e'],
  [strings.shortcuts.forward, 'f'],
  [strings.shortcuts.unread, 'u'],
  [strings.shortcuts.trash, 't'],
  [strings.shortcuts.select, 'x / X'],
  [strings.shortcuts.clearSelection, 'Esc'],
  [strings.shortcuts.search, '/'],
];

/** The profile the address asks for, if it asks for one. */
function personIn(hash: string): Person | null {
  const [, kind, id] = /^(customer|agent)\/(\d+)$/.exec(hash) ?? [];
  return kind ? { kind: kind as Person['kind'], id: Number(id) } : null;
}

const open = (id: number) => {
  // One that was marked as unread while open is read by opening it again.
  if (fromHash() === id) letRead([id]);
  location.hash = String(id);
};

/** Moves through the cards in the order they are on screen, whichever groups are open. */
function step(by: number) {
  const cards = [...document.querySelectorAll<HTMLElement>('[data-ticket]')];
  const at = cards.findIndex((c) => Number(c.dataset.ticket) === fromHash());
  const card = cards[Math.min(Math.max(at < 0 ? 0 : at + by, 0), cards.length - 1)];
  card?.scrollIntoView({ block: 'nearest' });
  if (card) open(Number(card.dataset.ticket));
}

/** Brings the drawer back: after closing it, and on a phone. */
function OpenDrawer() {
  const { open, isMobile } = useSidebar();
  if (open && !isMobile) return null;
  return (
    <SidebarTrigger
      className="absolute top-2.5 left-2 z-10"
      aria-label={strings.sidebar.openDrawer}
    />
  );
}

/** How wide the drawer was left on this device. */
function rememberedWidth() {
  try {
    return Number(localStorage.getItem('drawer')) || DRAWER.default;
  } catch {
    return DRAWER.default;
  }
}

/** Selects the ticket the keyboard is on, or the open one. */
function SelectKeys() {
  const { toggle } = useSelection();
  const press = (range: boolean) => () => {
    const card = currentCard();
    if (card) toggle(card, range);
  };
  useShortcuts({ x: press(false), X: press(true) });
  return null;
}

export function Inbox({ me }: { me: Agent }) {
  const [width, setWidth] = useState(rememberedWidth);
  const [selected, setSelected] = useState(fromHash);
  const [help, setHelp] = useState(false);
  /** The draft in the new message window, while that is open. */
  const [composing, setComposing] = useState<string>();
  const person = personIn(useHash());
  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api<{ items: Agent[] }>('/agents'),
  });

  useEffect(() => {
    const changed = () => setSelected(fromHash());
    addEventListener('hashchange', changed);
    return () => removeEventListener('hashchange', changed);
  }, []);

  useEffect(() => {
    const leave = (event: KeyboardEvent) => {
      if (event.key === 'Escape') (event.target as HTMLElement).blur();
    };
    addEventListener('keydown', leave);
    return () => removeEventListener('keydown', leave);
  }, []);

  useShortcuts({
    j: () => step(1),
    k: () => step(-1),
    '/': () => document.querySelector<HTMLInputElement>('#search')?.focus(),
    '?': () => setHelp(true),
  });

  function resize(next: number) {
    setWidth(next);
    try {
      localStorage.setItem('drawer', String(next));
    } catch {
      // Not kept, which only means the default next time.
    }
  }

  return (
    <SidebarProvider
      // No width animation, so the drawer keeps up with the pointer while dragged.
      className="h-dvh **:data-[slot=sidebar-container]:transition-none **:data-[slot=sidebar-gap]:transition-none"
      style={{ '--sidebar-width': `${width}px` } as CSSProperties}
    >
      <ComposeContext value={setComposing}>
        <SelectionProvider>
          <SelectKeys />
          <AppSidebar
            me={me}
            selected={selected}
            onOpen={open}
            onHelp={() => setHelp(true)}
            width={width}
            onResize={resize}
          />
          {/* Makes room for the button that opens the drawer. */}
          <SidebarInset className="min-w-0 flex-row overflow-hidden max-md:[&_header]:pl-12 md:peer-data-[state=collapsed]:[&_header]:pl-12">
            <OpenDrawer />
            {person ? (
              <Profile key={`${person.kind}/${person.id}`} {...person} />
            ) : selected ? (
              <Ticket key={selected} id={selected} me={me} agents={agents.data?.items ?? []} />
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <InboxIcon />
                  </EmptyMedia>
                  <EmptyTitle>{strings.inbox.noTicket}</EmptyTitle>
                  <EmptyDescription>
                    {strings.inbox.pickBefore} <Kbd>j</Kbd>
                    {strings.inbox.pickAfter}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </SidebarInset>
          <Dialog open={help} onOpenChange={setHelp}>
            <DialogContent aria-describedby={undefined}>
              <DialogHeader>
                <DialogTitle>{strings.sidebar.shortcuts}</DialogTitle>
              </DialogHeader>
              <dl className="grid gap-2 text-sm">
                {SHORTCUTS.map(([what, keys]) => (
                  <div key={what} className="flex items-center justify-between gap-4">
                    <dt>{what}</dt>
                    <dd>
                      <Kbd>{keys}</Kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </DialogContent>
          </Dialog>
          {composing && (
            <Compose key={composing} id={composing} onClose={() => setComposing(undefined)} />
          )}
        </SelectionProvider>
      </ComposeContext>
    </SidebarProvider>
  );
}
