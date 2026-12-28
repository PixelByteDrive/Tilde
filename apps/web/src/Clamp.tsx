import { cn } from 'cn';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { strings } from '@tilde/shared/strings';

/** Five lines of 14px text at 1.45. */
const LIMIT = 102;

/** Shows the first five lines of something long, and the rest when asked. */
export function Clamp({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [all, setAll] = useState(false);

  useEffect(() => {
    // Watched, because the height changes with the width and when a frame loads.
    const observer = new ResizeObserver(() => setLong(content.current!.offsetHeight > LIMIT + 2));
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);

  const cut = long && !all;
  return (
    <div className="grid justify-items-start gap-1">
      <div
        className={cn('w-full overflow-hidden', cut && 'mask-b-from-60%')}
        style={all ? undefined : { maxHeight: LIMIT }}
      >
        <div ref={content}>{children}</div>
      </div>
      {long && (
        <Button
          variant="link"
          size="xs"
          className="px-0"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? strings.message.showLess : strings.message.showMore}
        </Button>
      )}
    </div>
  );
}
