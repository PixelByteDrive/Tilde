import { useQuery } from '@tanstack/react-query';
import type { Agent, Notification } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import { useEffect, useRef } from 'react';
import { api } from './api';
import { announce } from './notify';

interface News {
  items: Notification[];
  cursor: number;
  unread: number;
}

/** The count in the title, and a dot on the icon, which is all that a narrow tab shows. */
function useTitle(unread: number) {
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel=icon]');
    const set = (count: number) => {
      document.title = strings.notifications.title(count);
      icon?.setAttribute('href', count > 0 ? '/tilde-unread.svg' : '/tilde.svg');
    };
    set(unread);
    return () => set(0);
  }, [unread]);
}

/**
 * Asks what is new, also while the tab is in the background, where everything else rests. That is
 * one small request, and less often: every 15 seconds, which browsers stretch to a minute in a tab
 * nobody has looked at for a while.
 */
export function Notifier({ me }: { me: Agent }) {
  const cursor = useRef<number>(undefined);
  const seen = useRef(new Set<number>());
  const news = useQuery({
    queryKey: ['notifications', me.id],
    queryFn: async () => {
      const after = cursor.current;
      const latest = await api<News>(
        `/notifications${after === undefined ? '' : `?after=${after}`}`,
      );
      cursor.current = Math.max(cursor.current ?? 0, latest.cursor);
      const fresh = latest.items.filter((item) => !seen.current.has(item.id));
      for (const { id } of fresh) seen.current.add(id);
      // What the first answer holds had happened before this page was opened.
      if (after !== undefined) void announce(fresh);
      return latest;
    },
    refetchInterval: () => (document.hidden ? 15_000 : 5000),
    refetchIntervalInBackground: true,
  });
  useTitle(news.data?.unread ?? 0);
  return null;
}
