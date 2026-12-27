import { useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { KeyboardIcon, LogOutIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from '@/components/ui/sidebar';
import { api } from './api';
import { Drawer } from './Drawer';
import { PersonAvatar } from './PersonAvatar';
import { ResizeHandle } from './ResizeHandle';

interface Props {
  me: Agent;
  selected: number | null;
  onOpen: (id: number) => void;
  onHelp: () => void;
  width: number;
  onResize: (width: number) => void;
}

/** The drawer of tickets, with whoever is signed in at the bottom. */
export function AppSidebar({ me, selected, onOpen, onHelp, width, onResize }: Props) {
  const queries = useQueryClient();

  async function signOut() {
    await api('/auth/logout', {});
    await queries.resetQueries();
  }

  return (
    <Sidebar>
      <SidebarHeader className="px-3 pt-3">
        <strong>Tilde</strong>
      </SidebarHeader>
      <SidebarContent>
        <Drawer selected={selected} onOpen={onOpen} />
      </SidebarContent>
      <SidebarFooter>
        <Button variant="ghost" size="sm" onClick={onHelp}>
          <KeyboardIcon />
          Keyboard shortcuts
          <Kbd>?</Kbd>
        </Button>
        <div className="flex items-center gap-2 border-t px-1 pt-2">
          <PersonAvatar name={me.name} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-medium">{me.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {me.role === 'admin' ? 'Admin' : 'Agent'}
            </p>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Sign out" onClick={signOut}>
            <LogOutIcon />
          </Button>
        </div>
      </SidebarFooter>
      <ResizeHandle width={width} onResize={onResize} />
    </Sidebar>
  );
}
