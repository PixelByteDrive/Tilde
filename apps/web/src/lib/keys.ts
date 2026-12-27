import { useEffect } from 'react';

/** Single-letter shortcuts, ignored while typing or while a menu or dialog has the keyboard. */
export function useShortcuts(handlers: Record<string, () => void>) {
  useEffect(() => {
    function pressed(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (
        target.closest('input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]')
      )
        return;
      const handler = handlers[event.key];
      if (!handler) return;
      event.preventDefault();
      handler();
    }
    addEventListener('keydown', pressed);
    return () => removeEventListener('keydown', pressed);
  });
}
