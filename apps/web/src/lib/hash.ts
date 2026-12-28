import { useSyncExternalStore } from 'react';

function subscribe(changed: () => void) {
  addEventListener('hashchange', changed);
  return () => removeEventListener('hashchange', changed);
}

/** What the address says is open: a ticket's number, or a settings page. */
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash.slice(1));
