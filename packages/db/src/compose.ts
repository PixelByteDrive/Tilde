import { Rejected } from '@tilde/core';
import type { Storage } from '@tilde/storage';
import { strings } from '@tilde/shared/strings';
import type { Executor } from './client';
import { createConversation } from './conversations';
import { type ForwardedFrom, noteForward } from './forward';
import { findOrCreateCustomer } from './incoming';
import { listMailboxes } from './queries';
import { type Outgoing, queueReply } from './replies';
import { assignConversation } from './tickets';

export interface Compose extends Outgoing {
  agentId: number | null;
  /** The ticket is with the first of these. */
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  /** May be left out when there is only one. */
  mailboxId?: number;
  requestId?: string;
  automatic?: boolean;
  /** False leaves the writer's signature out. */
  signature?: boolean;
  /** The ticket this sends something on from, which gets a note that says so. */
  forward?: ForwardedFrom;
}

class AlreadySent {
  constructor(readonly conversationId: number) {}
}

/**
 * A ticket the team starts. It belongs to whoever writes it. No `conversation.created`
 * event is written, so that rules meant for customers' mail do not answer it.
 */
export async function composeConversation(
  db: Executor,
  outbox: { storage: Storage; secretKey: string | undefined },
  { to, mailboxId, subject, forward, ...message }: Compose,
): Promise<number> {
  const email = to[0]?.trim().toLowerCase();
  if (!email) throw new Rejected(strings.errors.badRecipients, 400);
  try {
    return await db.transaction(async (tx) => {
      let from = mailboxId;
      if (!from) {
        const [only, another] = await listMailboxes(tx);
        if (!only || another) throw new Rejected(strings.errors.chooseMailbox, 400);
        from = only.id;
      }
      const conversation = await createConversation(tx, {
        subject,
        mailboxId: from,
        customerId: await findOrCreateCustomer(tx, { email, name: null }),
      });
      if (message.agentId !== null) {
        await assignConversation(tx, conversation.id, {
          add: message.agentId,
          by: message.agentId,
        });
      }
      const sent = await queueReply(tx, outbox, {
        ...message,
        conversationId: conversation.id,
        to,
        opening: true,
        forwarded: !!forward,
      });
      // The same request was made before, so undo this second ticket.
      if (sent.conversationId !== conversation.id) throw new AlreadySent(sent.conversationId);
      if (forward) await noteForward(tx, forward, conversation.id, { ...message, to });
      return conversation.id;
    });
  } catch (error) {
    if (error instanceof AlreadySent) return error.conversationId;
    throw error;
  }
}
