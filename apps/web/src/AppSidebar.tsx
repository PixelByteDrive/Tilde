import { useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  KeyboardIcon,
  LogOutIcon,
  PanelLeftCloseIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  useSidebar,
} from '@/components/ui/sidebar';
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
  const { toggleSidebar } = useSidebar();

  async function signOut() {
    await api('/auth/logout', {});
    await queries.resetQueries();
  }

  return (
    <Sidebar>
      <SidebarHeader className="flex-row items-center gap-1 px-3 pt-3 [&_button:not(:hover)]:text-muted-foreground [&_svg]:stroke-[1.5]">
        <strong className="mr-auto">Tilde</strong>
        <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={() => history.back()}>
          <ArrowLeftIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Forward"
          onClick={() => history.forward()}
        >
          <ArrowRightIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close drawer" onClick={toggleSidebar}>
          <PanelLeftCloseIcon />
        </Button>
      </SidebarHeader>
      <SidebarContent>
        <Drawer selected={selected} onOpen={onOpen} />
      </SidebarContent>
      <SidebarFooter>
        <div className="flex items-center gap-2 border-t px-2 py-3 [&_button:not(:hover)]:text-muted-foreground [&_svg]:stroke-[1.5]">
          <PersonAvatar name={me.name} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-medium">{me.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {me.role === 'admin' ? 'Admin' : 'Agent'}
            </p>
          </div>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={onHelp}
          >
            <KeyboardIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Sign out" onClick={signOut}>
            <LogOutIcon />
          </Button>
        </div>
      </SidebarFooter>
      <ResizeHandle width={width} onResize={onResize} />
    </Sidebar>
  );
}
