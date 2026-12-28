import { Rejected } from '@tilde/core';
import { deriveKey, type Storage } from '@tilde/storage';
import { replyHeaders } from '@tilde/threading';
import type { OutboundMessage } from '@tilde/transports';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { strings } from '@tilde/shared/strings';
import type { Executor, Tx } from './client';
import { addMessage, lockLive } from './conversations';
import { finishDraft } from './drafts';
import { attachFiles, type OutgoingFiles, type StoredFile, takeFiles } from './files';
import {
  conversations,
  customers,
  events,
  mailboxes,
  messageIds,
  messages,
  participants,
} from './schema';
import { getSignature, sign } from './signatures';

/** What someone sends, however they send it. */
export interface Outgoing extends OutgoingFiles {
  /** The version of the draft it was written in, which goes when this is sent. */
  draftVersion?: string;
}

/** The mail as it is stored until it is sent. Its files are read from storage only then. */
export type StoredOutbound = Omit<OutboundMessage, 'attachments'> & { attachments?: StoredFile[] };

export interface Reply extends Outgoing {
  conversationId: number;
  /** Null when a rule writes it. */
  agentId: number | null;
  text: string;
  /** The formatted version of `text`, already sanitized. */
  html?: string;
  /** Marks mail no person wrote, so other systems do not answer it. */
  automatic?: boolean;
  /** Defaults to the conversation's customer. */
  to?: string[];
  cc?: string[];
  /** Gets a copy without anyone else being told, and is not added to the participants. */
  bcc?: string[];
  /** False leaves the writer's signature out. Mail no person wrote never has one. */
  signature?: boolean;
  /** For the first message of a ticket, whose subject gets no "Re:". */
  opening?: boolean;
  /** Has someone else's message under it, which the signature goes above. */
  forwarded?: boolean;
  /** Repeating a request (a double click, a client retry) returns the first message. */
  requestId?: string;
}

interface Outbox {
  storage: Storage;
  secretKey: string | undefined;
}

type SendStatus = NonNullable<(typeof messages.$inferSelect)['sentStatus']>;

function record(tx: Tx, type: string, message: typeof messages.$inferSelect, extra = {}) {
  const payload = { conversationId: message.conversationId, messageId: message.id, ...extra };
  return tx.insert(events).values({ type, payload });
}

/** Stores an agent's reply ready to send. Nothing leaves until a sender picks it up. */
export function queueReply(db: Executor, { storage, secretKey }: Outbox, reply: Reply) {
  const threadingSecret = deriveKey(secretKey, 'threading').toString('hex');
  return db.transaction(async (tx) => {
    const conversationId = await lockLive(tx, reply.conversationId);
    const [found] = await tx
      .select({
        subject: conversations.subject,
        mailbox: mailboxes,
        customerEmail: customers.primaryEmail,
      })
      .from(conversations)
      .innerJoin(mailboxes, eq(mailboxes.id, conversations.mailboxId))
      .innerJoin(customers, eq(customers.id, conversations.customerId))
      .where(eq(conversations.id, conversationId));
    const { subject, mailbox, customerEmail } = found!;

    // A failed message may never have arrived, so later replies do not point at it.
    const thread = await tx
      .select({ id: messageIds.rfcMessageId })
      .from(messageIds)
      .innerJoin(messages, eq(messages.id, messageIds.messageId))
      .where(
        and(
          eq(messageIds.conversationId, conversationId),
          sql`${messages.sentStatus} is distinct from 'failed'`,
          ne(messages.direction, 'note'),
        ),
      )
      .orderBy(asc(messages.createdAt), asc(messages.id));
    const headers = replyHeaders({
      mailboxAddress: mailbox.address,
      conversationId,
      secret: threadingSecret,
      chain: thread.map((row) => row.id),
    });

    if (reply.requestId) {
      const hash = createHash('sha256').update(`${reply.agentId}:${reply.requestId}`).digest('hex');
      headers.messageId = headers.messageId.replace(/^<[^@]+/, `<${hash.slice(0, 32)}`);
      const [sent] = await tx
        .select({ message: messages })
        .from(messageIds)
        .innerJoin(messages, eq(messages.id, messageIds.messageId))
        .where(eq(messageIds.rfcMessageId, headers.messageId));
      if (sent) return sent.message;
    }

    // Someone named twice gets one copy, under the first heading that names them.
    const seen = new Set<string>();
    const once = (list: string[] = []) =>
      list
        .map((address) => address.trim().toLowerCase())
        .filter((address) => !seen.has(address) && seen.add(address));
    const to = once(reply.to ?? [customerEmail]);
    const cc = once(reply.cc);
    const bcc = once(reply.bcc);
    if (to.length === 0 || [...seen].some((address) => !address.includes('@'))) {
      throw new Rejected(strings.errors.badRecipients, 400);
    }
    await finishDraft(tx, reply.agentId, reply.draftVersion);
    const files = await takeFiles(tx, reply);
    const signature =
      reply.agentId === null || reply.automatic || reply.signature === false
        ? null
        : await getSignature(tx, reply.agentId);
    const { text, html } = signature ? sign(reply, signature, reply.forwarded) : reply;
    // Gmail only threads a reply whose subject matches, so our placeholder is never sent.
    const original = subject === strings.mail.noSubject ? '' : subject;
    const outbound: StoredOutbound = {
      ...headers,
      from: { address: mailbox.address, name: mailbox.fromName ?? undefined },
      to,
      cc,
      bcc,
      subject: reply.opening || /^re:/i.test(original) ? original : `Re: ${original}`.trimEnd(),
      text,
      html,
      attachments: files.length > 0 ? files : undefined,
      autoSubmitted: reply.automatic,
    };
    // A rollback leaves an unused file behind, which is harmless.
    const rawMimeRef = await storage.put('outbox', Buffer.from(JSON.stringify(outbound)));
    const message = await addMessage(tx, conversationId, {
      direction: 'outbound',
      authorAgentId: reply.agentId,
      bodyText: text,
      bodyHtmlSanitized: html,
      sentStatus: 'queued',
      rawMimeRef,
      rfcMessageId: headers.messageId,
    });
    await attachFiles(tx, message.id, files);
    await tx
      .insert(participants)
      .values([
        ...to.map((address) => ({ conversationId, address, role: 'to' as const })),
        ...cc.map((address) => ({ conversationId, address, role: 'cc' as const })),
      ])
      .onConflictDoNothing();
    await record(tx, 'message.queued', message);
    return message;
  });
}

/** An internal note. It has no send status or Message-ID, so it can never be emailed. */
export function addNote(
  db: Executor,
  note: Outgoing & Pick<Reply, 'conversationId' | 'agentId' | 'text' | 'html'>,
) {
  return db.transaction(async (tx) => {
    // Locked first, as when saving a draft or merging, so that none of them wait on each other.
    await lockLive(tx, note.conversationId);
    await finishDraft(tx, note.agentId, note.draftVersion);
    const files = await takeFiles(tx, note);
    const message = await addMessage(tx, note.conversationId, {
      direction: 'note',
      authorAgentId: note.agentId,
      bodyText: note.text,
      bodyHtmlSanitized: note.html,
    });
    await attachFiles(tx, message.id, files);
    await record(tx, 'message.note_added', message);
    return message;
  });
}

/**
 * Moves a message along the send lifecycle and records it. Returns undefined, changing
 * nothing, if the message is not in one of the `from` states.
 */
export function setSendStatus(
  db: Executor,
  messageId: number,
  from: SendStatus[],
  to: SendStatus,
  event: string,
  detail: Record<string, unknown> = {},
  changes: { rawMimeRef?: string; providerMessageId?: string } = {},
) {
  return db.transaction(async (tx) => {
    const [message] = await tx
      .update(messages)
      .set({ ...changes, sentStatus: to })
      .where(and(eq(messages.id, messageId), inArray(messages.sentStatus, from)))
      .returning();
    if (message) await record(tx, event, message, detail);
    return message;
  });
}

/** A person's decision to send a failed message again. */
export function retryMessage(db: Executor, messageId: number) {
  return setSendStatus(db, messageId, ['failed'], 'queued', 'message.retry_requested');
}
