import { ChevronDownIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useShortcuts } from '@/lib/keys';

interface Props {
  label: string;
  /** Pressing this key opens the menu. */
  shortcut?: string;
  /** One with `checked` is a tick box, and choosing it leaves the menu open. */
  options: { label: string; choose: () => void; checked?: boolean }[];
}

export function ShortcutMenu({ label, shortcut, options }: Props) {
  const [open, setOpen] = useState(false);
  useShortcuts(shortcut ? { [shortcut]: () => setOpen(true) } : {});
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          {label}
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48 rounded-[10px]">
        <DropdownMenuGroup>
          {options.map(({ label, choose, checked }) =>
            checked === undefined ? (
              <DropdownMenuItem key={label} onSelect={choose}>
                {label}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuCheckboxItem
                key={label}
                checked={checked}
                onSelect={(event) => {
                  event.preventDefault();
                  choose();
                }}
              >
                {label}
              </DropdownMenuCheckboxItem>
            ),
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
