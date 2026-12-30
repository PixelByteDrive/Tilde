import { strings } from '@tilde/shared/strings';
import { ChevronDownIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useVisibleArea } from '@/hooks/use-visible-area';

/** The message box over the whole of a phone's screen. Collapsing it goes back to the ticket. */
export function ComposerSheet({
  title,
  onCollapse,
  children,
}: {
  title: string;
  onCollapse: () => void;
  children: ReactNode;
}) {
  const area = useVisibleArea();
  return (
    <Sheet open onOpenChange={(open) => !open && onCollapse()}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        aria-describedby={undefined}
        className="gap-0 bg-background data-[side=bottom]:h-dvh data-[side=bottom]:border-t-0"
        style={area && { top: area.top, height: area.height, bottom: 'auto' }}
      >
        <div className="flex items-center justify-between gap-2 border-b py-2 pr-2 pl-4">
          <SheetTitle className="truncate">{title}</SheetTitle>
          <Button
            variant="ghost"
            size="icon"
            aria-label={strings.composer.collapse}
            title={strings.composer.collapse}
            onClick={onCollapse}
          >
            <ChevronDownIcon />
          </Button>
        </div>
        {children}
      </SheetContent>
    </Sheet>
  );
}
