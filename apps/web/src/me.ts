import { useQuery } from '@tanstack/react-query';
import type { Me } from '@tilde/shared';
import { api, ApiError } from './api';
import { drafts } from './drafts';

/** Whoever is signed in. Null when nobody is. */
export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    // Signed out is data, not an error: a refetch of a failed query drops back to loading,
    // which would unmount the login form and whatever was typed in it.
    queryFn: async () => {
      try {
        const me = await api<{ agent: Me }>('/me');
        drafts.forAgent(me.agent.id);
        return me;
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) return null;
        throw cause;
      }
    },
    retry: false,
  });
