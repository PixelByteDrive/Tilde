import { EllipsisIcon, PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { strings } from '@tilde/shared/strings';

/** The button above the list, which opens an empty form. */
export function AddLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button size="sm" asChild>
      <a href={href}>
        <PlusIcon data-icon="inline-start" />
        {children}
      </a>
    </Button>
  );
}

/** A rule or macro in its list: its name, which opens it, and what it does in words. */
export function AutomationRow({
  name,
  href,
  sentence,
  badge,
  before,
  after,
  onDelete,
}: {
  name: string;
  href: string;
  sentence: string;
  badge?: ReactNode;
  before?: ReactNode;
  after?: ReactNode;
  onDelete: () => void;
}) {
  return (
    <Item
      role="listitem"
      variant="outline"
      aria-label={name}
      className="flex-nowrap items-start rounded-xl py-3 pr-3 pl-4 has-data-[slot=item-media]:pl-2"
    >
      {before && <ItemMedia className="translate-y-0! flex-col gap-0">{before}</ItemMedia>}
      <ItemContent className="min-w-0 wrap-anywhere">
        <ItemTitle className="flex! w-auto flex-wrap gap-y-0.5">
          <a href={href} className="hover:underline">
            {name}
          </a>
          {badge}
        </ItemTitle>
        <ItemDescription className="line-clamp-none">{sentence}</ItemDescription>
      </ItemContent>
      <ItemActions>
        {after}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              quiet
              aria-label={strings.rules.moreActions(name)}
            >
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-36">
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <a href={href}>{strings.rules.editItem}</a>
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                {strings.rules.delete}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </ItemActions>
    </Item>
  );
}
