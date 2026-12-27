import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

interface Props {
  label: string;
  /** Pressing this key opens the menu. */
  shortcut?: string;
  options: { label: string; choose: () => void }[];
}

export function Menu({ label, shortcut, options }: Props) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!shortcut) return;
    function pressed(event: globalThis.KeyboardEvent) {
      if ((event.target as HTMLElement).matches('input, textarea, select')) return;
      if (event.key !== shortcut || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      setOpen(true);
    }
    addEventListener('keydown', pressed);
    return () => removeEventListener('keydown', pressed);
  }, [shortcut]);

  useEffect(() => {
    if (open) list.current?.querySelector('button')?.focus();
  }, [open]);

  function move(event: KeyboardEvent) {
    const items = [...list.current!.querySelectorAll('button')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[event.key];
    if (step) {
      items[(at + step + items.length) % items.length]?.focus();
      // Keep the same keys from moving between tickets underneath.
      event.stopPropagation();
      event.preventDefault();
    }
    if (event.key === 'Escape') setOpen(false);
  }

  return (
    <span
      className="menu"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <div role="menu" ref={list} onKeyDown={move}>
          {options.map((option) => (
            <button
              key={option.label}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                option.choose();
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
