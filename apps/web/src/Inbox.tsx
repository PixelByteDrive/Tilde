import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { KeyboardIcon, LogOutIcon } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { useShortcuts } from '@/lib/keys';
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

const open = (id: number) => {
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

export function Inbox({ me }: { me: Agent }) {
  const queries = useQueryClient();
  const [selected, setSelected] = useState(fromHash);
  const [help, setHelp] = useState(false);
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

  async function signOut() {
    await api('/auth/logout', {});
    await queries.resetQueries();
  }

  return (
    <SidebarProvider className="h-dvh" style={{ '--sidebar-width': '19rem' } as CSSProperties}>
      <Sidebar>
        <SidebarHeader className="flex-row items-center gap-2 px-3 pt-3">
          <strong>Tilde</strong>
          <span className="text-xs text-muted-foreground">
            {me.name}
            {me.role === 'admin' && ' · admin'}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label="Sign out"
            onClick={signOut}
          >
            <LogOutIcon />
          </Button>
        </SidebarHeader>
        <SidebarContent>
          <Drawer selected={selected} onOpen={open} />
        </SidebarContent>
        <SidebarFooter>
          <Button variant="ghost" size="sm" onClick={() => setHelp(true)}>
            <KeyboardIcon />
            Keyboard shortcuts
            <Kbd>?</Kbd>
          </Button>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-w-0 flex-row overflow-hidden">
        <SidebarTrigger className="absolute top-2 right-2 z-10 md:hidden" />
        {selected ? (
          <Ticket key={selected} id={selected} me={me} agents={agents.data?.items ?? []} />
        ) : (
          <p className="m-auto text-muted-foreground">Pick a ticket, or press j.</p>
        )}
      </SidebarInset>
      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
          </DialogHeader>
          <dl className="grid gap-2 text-sm">
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys} className="flex items-center justify-between gap-4">
                <dt>{what}</dt>
                <dd>
                  <Kbd>{keys}</Kbd>
                </dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </SidebarProvider>
  );
}
