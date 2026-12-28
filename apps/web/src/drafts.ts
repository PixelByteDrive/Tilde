import { useQuery } from '@tanstack/react-query';
import type { Draft as Saved } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { api, ApiError, uploadFile } from './api';
import { type Draft, Drafts, type Place, type Remote, Stale } from './draft';

/** Drafts as React and the API see them. How they work is in `draft.ts`. */

async function staleOr<T>(work: Promise<T>) {
  try {
    return await work;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && 'draft' in error.answer) {
      throw new Stale(error.answer.draft as Saved | null);
    }
    throw error;
  }
}

const remote: Remote = {
  save(place, draft, leaving) {
    const path =
      'id' in place
        ? `/drafts/${place.id}`
        : `/conversations/${place.conversationId}/drafts/${place.kind}`;
    // Outlives the page, which only small requests can.
    return staleOr(api<Saved>(path, draft, 'PUT', { keepalive: leaving }));
  },
  discard: (id, version) => staleOr(api(`/drafts/${id}?version=${version}`, undefined, 'DELETE')),
  upload: uploadFile,
};

/** Says so elsewhere on the screen when a draft that is not on it cannot be saved. */
function onChange({ watchers, state }: Draft) {
  if (watchers === 0 && (state.status === 'failed' || state.status === 'conflict')) {
    toast.error(strings.drafts.notSaved, {
      id: 'draft',
      duration: Infinity,
      description: state.error?.message ?? strings.drafts.conflict,
    });
  } else if (!drafts.atRisk) toast.dismiss('draft');
}

export const drafts = new Drafts(remote, onChange);

addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void drafts.save(true);
});
addEventListener('pagehide', () => void drafts.save(true));
addEventListener('beforeunload', (event) => {
  if (drafts.atRisk) event.preventDefault();
});

/** Keeps the drafts on a ticket, or with null those of new messages, up to date. */
export function useSavedDrafts(conversationId: number | null) {
  return useQuery({
    queryKey: ['drafts', conversationId],
    queryFn: async () => {
      const asked = drafts.now();
      const path = conversationId === null ? '/drafts' : `/conversations/${conversationId}/drafts`;
      const { items } = await api<{ items: Saved[] }>(path);
      drafts.received(conversationId, items, asked);
      return items;
    },
  });
}

/** One draft to show and change. It is saved at once when it is no longer shown. */
export function useDraft(place: Place) {
  const key = JSON.stringify(place);
  const draft = useMemo(() => drafts.at(JSON.parse(key) as Place), [key]);
  const state = useSyncExternalStore(draft.subscribe, () => draft.state);
  useEffect(() => {
    draft.watchers++;
    return () => {
      draft.watchers--;
      void draft.save();
    };
  }, [draft]);
  return { draft, state };
}

/** Drafts of new messages, the latest first, with what this tab has not saved yet. */
export function useNewDrafts() {
  const order = useSavedDrafts(null).data?.map((draft) => draft.id) ?? [];
  const here = useSyncExternalStore(drafts.subscribe, drafts.newOnes);
  return here
    .filter((draft) => !draft.blank)
    .map((draft) => ({
      id: (draft.place as { id: string }).id,
      subject: draft.state.body.subject,
      to: draft.state.body.recipients?.to ?? [],
      /** While it is open, the window itself says so. */
      failed: draft.watchers === 0 && ['failed', 'conflict'].includes(draft.state.status),
    }))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}
