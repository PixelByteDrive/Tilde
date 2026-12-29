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
  useSidebar,
} from '@/components/ui/sidebar';
import { strings } from '@tilde/shared/strings';
import { api } from './api';
import { drafts } from './drafts';
import { Drawer } from './Drawer';
import { PersonAvatar } from './PersonAvatar';
import { PersonLink } from './PersonLink';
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
      await drafts.save();
      await api('/auth/logout', {});
      drafts.forget();
      await queries.resetQueries();
    } catch (error) {
      toast.error(strings.sidebar.signOutFailed, { description: (error as Error).message });
    }
  }

  return (
    <Sidebar>
      <div className="relative flex min-h-0 flex-1 flex-col gap-1.5 px-2 py-2.5">
        <SidebarHeader className="flex-row items-center gap-1 px-1 py-0 text-muted-foreground">
          <img
            className="mr-auto size-6"
            src="/tilde.svg"
            alt={strings.appName}
            width={24}
            height={24}
          />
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
        <SidebarContent className="overflow-hidden">
          <Drawer me={me} selected={selected} onOpen={onOpen} />
        </SidebarContent>
        <SidebarFooter className="border-t p-0">
          <div className="flex items-center gap-2 px-2 pt-3 pb-1">
            <PersonAvatar name={me.name} />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-medium">
                <PersonLink kind="agent" id={me.id}>
                  {me.name}
                </PersonLink>
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {me.role.builtIn ? strings.roles[me.role.builtIn] : me.role.name}
              </p>
            </div>
            <Button variant="ghost" size="icon-sm" quiet asChild>
              <a
                href="#settings"
                aria-label={strings.sidebar.settings}
                title={strings.sidebar.settings}
              >
                <SettingsIcon />
              </a>
            </Button>
            <Button
              variant="outline"
              className="text-muted-foreground"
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
      </div>
    </Sidebar>
  );
}
