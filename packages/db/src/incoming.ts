import { Rejected } from '@tilde/core';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { strings } from '@tilde/shared/strings';
import type { Db, Executor, Tx } from './client';
import { addMessage, createConversation, lockLive } from './conversations';
import {
  agents,
  attachments,
  conversationReads,
  conversations,
  customerIdentities,
  customers,
  events,
  mailboxes,
  messageIds,
  messages,
  participants,
} from './schema';
import { changeStatus } from './status';

export interface IncomingMail {
  mailboxId: number;
  rfcMessageId: string;
  /** `outbound` is mail the team sent from somewhere else, found in the Sent folder. */
  direction: 'inbound' | 'outbound';
  /** The other side of the conversation. The email must be lowercased. */
  customer: { email: string; name: string | null };
  /** Null starts a new conversation. */
  conversationId: number | null;
  needsReview: boolean;
  subject: string;
  participants: { address: string; role: 'from' | 'to' | 'cc' }[];
  message: {
    bodyText: string;
    bodyHtmlSanitized: string | null;
    rawMimeRef: string;
    providerMessageId: string;
  };
  attachments: { filename: string; contentType: string; size: number; storageKey: string }[];
  /** Set for history: the date to file it under. History arrives closed, read and silent. */
  importedAt: Date | null;
  /** A customer's message opens the conversation again. */
  reopens: boolean;
  /** Null writes no events, so that nothing reacts to the message. */
  event: { automated: string | null } | null;
}

export async function isStored(db: Executor, rfcMessageId: string) {
  const rows = await db
    .select({ id: messageIds.messageId })
    .from(messageIds)
    .where(eq(messageIds.rfcMessageId, rfcMessageId));
  return rows.length > 0;
}

/** Which of these Message-IDs we have, and where they are. */
export async function findReferenced(db: Db, ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      rfcMessageId: messageIds.rfcMessageId,
      conversationId: messageIds.conversationId,
      lastMessageAt: conversations.lastMessageAt,
      createdAt: conversations.createdAt,
    })
    .from(messageIds)
    .innerJoin(conversations, eq(conversations.id, messageIds.conversationId))
    .where(inArray(messageIds.rfcMessageId, ids));
  return rows.map(({ createdAt, lastMessageAt, ...row }) => ({
    ...row,
    lastMessageAt: lastMessageAt ?? createdAt,
  }));
}

export async function conversationExists(db: Db, id: number) {
  const rows = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.id, id));
  return rows.length > 0;
}

export async function findOrCreateCustomer(tx: Tx, { email, name }: IncomingMail['customer']) {
  const find = async () => {
    let [row] = await tx.select().from(customers).where(eq(customers.primaryEmail, email));
    if (!row) {
      const [identity] = await tx
        .select()
        .from(customerIdentities)
        .innerJoin(customers, eq(customers.id, customerIdentities.customerId))
        .where(eq(customerIdentities.email, email));
      row = identity?.customers;
    }
    while (row?.mergedIntoId) {
      [row] = await tx.select().from(customers).where(eq(customers.id, row.mergedIntoId));
    }
    return row;
  };
  const found = await find();
  if (found) return found.id;
  await tx.insert(customers).values({ primaryEmail: email, name }).onConflictDoNothing();
  return (await find())!.id;
}

/**
 * Files one email in a single transaction. Returns null if its Message-ID is already stored.
 * Two writers racing on one Message-ID make the loser throw, and a retry then returns null.
 */
export function storeIncoming(db: Db, mail: IncomingMail) {
  return db.transaction(async (tx) => {
    if (await isStored(tx, mail.rfcMessageId)) return null;
    const imported = mail.importedAt !== null;
    const customerId = await findOrCreateCustomer(tx, mail.customer);
    const dates = mail.importedAt ? { createdAt: mail.importedAt } : {};

    let conversationId = mail.conversationId;
    const isNew = conversationId === null;
    if (conversationId === null) {
      ({ id: conversationId } = await createConversation(tx, {
        subject: mail.subject,
        mailboxId: mail.mailboxId,
        customerId,
        // History, and mail the team started elsewhere, is not waiting on anyone.
        status: imported || mail.direction === 'outbound' ? 'closed' : 'open',
        ...dates,
      }));
    } else {
      conversationId = await lockLive(tx, conversationId);
    }

    const message = await addMessage(tx, conversationId, {
      ...mail.message,
      ...dates,
      rfcMessageId: mail.rfcMessageId,
      direction: mail.direction,
      authorCustomerId: mail.direction === 'inbound' ? customerId : null,
      sentStatus: mail.direction === 'outbound' ? 'sent' : null,
    });
    if (mail.attachments.length > 0) {
      await tx
        .insert(attachments)
        .values(mail.attachments.map((a) => ({ ...a, messageId: message.id })));
    }
    if (mail.participants.length > 0) {
      await tx
        .insert(participants)
        .values(mail.participants.map((p) => ({ ...p, conversationId })))
        .onConflictDoNothing();
    }
    if (mail.needsReview) {
      await tx
        .update(conversations)
        .set({ needsReview: true })
        .where(eq(conversations.id, conversationId));
    }
    if (mail.reopens) await changeStatus(tx, conversationId, { type: 'inbound' });

    if (imported) {
      // History can be older than what the conversation already holds.
      await tx
        .update(conversations)
        .set({
          lastMessageAt: sql`(select max(created_at) from ${messages}
            where conversation_id = ${conversationId})`,
        })
        .where(eq(conversations.id, conversationId));
      // Only closed conversations: unread mail in a live one must stay unread.
      await tx.execute(sql`
        insert into ${conversationReads} (agent_id, conversation_id, last_read_message_id)
        select ${agents.id}, ${conversations.id}, ${message.id}::bigint
        from ${agents}, ${conversations}
        where ${conversations.id} = ${conversationId} and ${conversations.status} = 'closed'
        on conflict (agent_id, conversation_id) do update
        set last_read_message_id = excluded.last_read_message_id`);
    }

    if (mail.event) {
      const payload = { conversationId, messageId: message.id, ...mail.event };
      if (isNew) await tx.insert(events).values({ type: 'conversation.created', payload });
      if (mail.direction === 'inbound') {
        await tx.insert(events).values({ type: 'message.inbound', payload });
      }
    }
    return { conversationId, messageId: message.id };
  });
}

export async function insertMailbox(db: Db, values: typeof mailboxes.$inferInsert) {
  const [mailbox] = await db.insert(mailboxes).values(values).onConflictDoNothing().returning();
  if (!mailbox) throw new Rejected(strings.errors.alreadyConnected(values.address));
  return mailbox;
}

/** With `previous`, only replaces that one. False if something else is there now. */
export async function setCredentials(
  db: Db,
  id: number,
  credentialsRef: string,
  previous?: string,
) {
  const rows = await db
    .update(mailboxes)
    .set({ credentialsRef })
    .where(
      and(
        eq(mailboxes.id, id),
        previous === undefined ? undefined : eq(mailboxes.credentialsRef, previous),
      ),
    )
    .returning({ id: mailboxes.id });
  return rows.length > 0;
}

/** The name shown as the sender of mail from this address. Null shows the address alone. */
export async function setFromName(db: Db, id: number, fromName: string | null) {
  const rows = await db
    .update(mailboxes)
    .set({ fromName })
    .where(eq(mailboxes.id, id))
    .returning({ id: mailboxes.id });
  if (rows.length === 0) throw new Rejected(strings.errors.mailboxNotFound(id), 404);
}

/** Mailboxes that have been given credentials. */
export function connectedMailboxes(db: Db) {
  return db.select().from(mailboxes).where(isNotNull(mailboxes.credentialsRef));
}

export async function findMailbox(db: Db, address: string) {
  const [mailbox] = await db.select().from(mailboxes).where(eq(mailboxes.address, address));
  return mailbox ?? null;
}

export async function getMailbox(db: Db, id: number) {
  const [mailbox] = await db.select().from(mailboxes).where(eq(mailboxes.id, id));
  return mailbox ?? null;
}

/** Saves the cursor only if nobody else has changed it since it was read. */
export async function saveSyncCursor(
  db: Db,
  mailboxId: number,
  previous: string | null,
  next: string,
) {
  const rows = await db
    .update(mailboxes)
    .set({ syncCursor: next })
    .where(
      and(
        eq(mailboxes.id, mailboxId),
        sql`${mailboxes.syncCursor} is not distinct from ${previous}`,
      ),
    )
    .returning({ id: mailboxes.id });
  return rows.length > 0;
}
