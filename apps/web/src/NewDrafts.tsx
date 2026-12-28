import { strings } from '@tilde/shared/strings';
import { FilePenLineIcon } from 'lucide-react';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';
import { useNewDrafts } from './drafts';

const words = strings.drafts;

/** New messages that were started and not sent, above the tickets. Nothing when there are none. */
export function NewDrafts({ onOpen }: { onOpen: (id: string) => void }) {
  const drafts = useNewDrafts();
  if (drafts.length === 0) return null;
  return (
    <SidebarGroup className="p-0" role="region" aria-label={words.title}>
      <SidebarGroupLabel>
        {words.title}
        <span className="ml-1.5 tabular-nums">({drafts.length})</span>
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="max-h-48 overflow-y-auto">
          {drafts.map(({ id, subject, to, failed }) => (
            <SidebarMenuItem key={id}>
              <SidebarMenuButton
                className="h-auto rounded-lg py-1.5 leading-[1.45]"
                onClick={() => onOpen(id)}
              >
                <FilePenLineIcon className="stroke-[1.5] text-muted-foreground" />
                <span className="grid min-w-0">
                  <span className="truncate">{subject.trim() || words.noSubject}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {failed ? (
                      <span className="text-destructive">{words.notSaved}</span>
                    ) : (
                      to.join(', ') || words.nobody
                    )}
                  </span>
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
