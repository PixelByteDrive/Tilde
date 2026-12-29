import { useMutation } from '@tanstack/react-query';
import type { Forward } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import { createContext, useContext } from 'react';
import { toast } from 'sonner';
import { api } from './api';
import { drafts } from './drafts';
import { uuid } from './lib/uuid';

/** Opens the new message window on a draft. */
export const ComposeContext = createContext<(draftId: string) => void>(() => {});

/** Opens the new message window with a message of a ticket in it, or without one, all of them. */
export function useForward(conversationId: number) {
  const open = useContext(ComposeContext);
  return useMutation({
    mutationFn: async (messageId: number | undefined) => {
      const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
      const path = `/conversations/${conversationId}/forward`;
      const made = await api<Forward>(path, { messageId, timeZone });
      const id = uuid();
      const draft = drafts.at({ id });
      draft.begin({
        subject: made.subject,
        // Room to write above it.
        html: `<p></p><p></p>${made.html}`,
        mailboxId: made.mailboxId,
        files: made.files,
        forwardOf: conversationId,
      });
      for (const filename of made.leftOut) draft.refuse(filename, strings.forward.noRoom);
      open(id);
    },
    onError: (error) => toast.error(strings.forward.failed, { description: error.message }),
  });
}
