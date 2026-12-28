import { useSyncExternalStore } from 'react';

/**
 * An open ticket marks itself as read. One that someone marks as unread meanwhile stays unread,
 * whatever arrives, until it is opened again.
 */
let kept: ReadonlySet<number> = new Set();
const listeners = new Set<() => void>();

function set(next: Set<number>) {
  kept = next;
  for (const listener of listeners) listener();
}

export const keepUnread = (ids: number[]) => set(new Set([...kept, ...ids]));
export const letRead = (ids: number[]) => set(new Set([...kept].filter((id) => !ids.includes(id))));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useKeptUnread = (id: number) => useSyncExternalStore(subscribe, () => kept.has(id));
