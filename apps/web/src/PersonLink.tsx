import { strings } from '@tilde/shared/strings';
import { LinkIcon } from 'lucide-react';
import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { copy } from './lib/copy';
import { Profile, type Person } from './Profile';

/**
 * A link to someone's profile. A plain click shows it in a dialog, over what is being worked
 * on; opened any other way, it is a page of its own. Never put one inside a button or a link.
 */
export function PersonLink({ kind, id, children }: Person & { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  const path = `#${kind}/${id}`;

  function show(event: MouseEvent) {
    // The browser's own: a new tab or window.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setOpen(true);
  }

  return (
    <>
      <a
        ref={link}
        href={path}
        aria-haspopup="dialog"
        onClick={show}
        className="rounded-sm underline decoration-border underline-offset-2 outline-none hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {children}
      </a>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="wrap-anywhere sm:max-w-md"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            link.current?.focus();
          }}
        >
          <Profile kind={kind} id={id} onLeave={() => setOpen(false)} />
          {/* Beside the button that closes the dialog. */}
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-2 right-10"
            aria-label={strings.copy.link}
            title={strings.copy.link}
            onClick={() => {
              const address = new URL(path, location.href).href;
              void copy(address, address);
            }}
          >
            <LinkIcon />
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
