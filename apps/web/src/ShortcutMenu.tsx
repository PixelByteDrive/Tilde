import { ChevronDownIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useShortcuts } from '@/lib/keys';

interface Props {
  label: string;
  /** Pressing this key opens the menu. */
  shortcut?: string;
  options: { label: string; choose: () => void }[];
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
      <DropdownMenuContent align="start" className="min-w-44">
        {options.map((option) => (
          <DropdownMenuItem key={option.label} onSelect={option.choose}>
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
