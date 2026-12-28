import { useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  KeyboardIcon,
  LogOutIcon,
  PanelLeftCloseIcon,
  SettingsIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarSeparator,
  useSidebar,
} from '@/components/ui/sidebar';
import { strings } from '@tilde/shared/strings';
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
    try {
      await api('/auth/logout', {});
      await queries.resetQueries();
    } catch (error) {
      toast.error(strings.sidebar.signOutFailed, { description: (error as Error).message });
    }
  }

  return (
    <Sidebar>
      <SidebarHeader className="flex-row items-center gap-1 px-3 pt-3">
        <strong className="mr-auto">{strings.appName}</strong>
        <Button
          variant="ghost"
          size="icon-sm"
          quiet
          aria-label={strings.sidebar.back}
          onClick={() => history.back()}
        >
          <ArrowLeftIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          quiet
          aria-label={strings.sidebar.forward}
          onClick={() => history.forward()}
        >
          <ArrowRightIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          quiet
          aria-label={strings.sidebar.closeDrawer}
          onClick={toggleSidebar}
        >
          <PanelLeftCloseIcon />
        </Button>
      </SidebarHeader>
      <SidebarContent>
        <Drawer selected={selected} onOpen={onOpen} />
      </SidebarContent>
      <SidebarSeparator className="data-horizontal:w-auto" />
      <SidebarFooter>
        <div className="flex items-center gap-2 px-2 py-2">
          <PersonAvatar name={me.name} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-medium">{me.name}</p>
            <p className="truncate text-xs text-muted-foreground">{strings.roles[me.role]}</p>
          </div>
          {me.role === 'admin' && (
            <Button variant="ghost" size="icon-sm" quiet asChild>
              <a
                href="#settings"
                aria-label={strings.sidebar.settings}
                title={strings.sidebar.settings}
              >
                <SettingsIcon />
              </a>
            </Button>
          )}
          <Button
            variant="outline"
            size="icon-sm"
            quiet
            aria-label={strings.sidebar.shortcuts}
            title={strings.sidebar.shortcutsHint}
            onClick={onHelp}
          >
            <KeyboardIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            quiet
            aria-label={strings.sidebar.signOut}
            onClick={signOut}
          >
            <LogOutIcon />
          </Button>
        </div>
      </SidebarFooter>
      <ResizeHandle width={width} onResize={onResize} />
    </Sidebar>
  );
}
