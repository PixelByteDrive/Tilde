import { Rejected } from '@tilde/core';
import type { Draft, DraftRecipients } from '@tilde/shared';
import { sanitizeHtml } from '@tilde/shared/html';
import { strings } from '@tilde/shared/strings';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Executor, Tx } from './client';
import { lockLive } from './conversations';
import { releaseUploads, setDraftUploads, uploadFields } from './files';
import { conversations, drafts, uploads } from './schema';

export interface DraftContent {
  html: string;
  recipients: DraftRecipients | null;
  subject: string;
  mailboxId: number | null;
  leaveOutSignature: boolean;
  uploadIds: number[];
  /** The ticket a new message sends something on from. */
  forwardOf?: number | null;
}

/** A new message by its id, or the one reply or note someone has on a ticket. */
export type DraftPlace = { id: string } | { conversationId: number; kind: 'reply' | 'note' };

type Row = typeof drafts.$inferSelect;

const NOBODY: DraftRecipients = {
  to: [],
  cc: [],
  bcc: [],
  typed: { to: '', cc: '', bcc: '' },
};

function stored(column: Row['recipients']) {
  if (!column) return { recipients: null, forwardOf: null };
  const { forwardOf = null, ...recipients } = column;
  return { recipients, forwardOf };
}

async function withFiles(db: Executor, rows: Row[]): Promise<Draft[]> {
  const files =
    rows.length === 0
      ? []
      : await db
          .select({ ...uploadFields, draftId: uploads.draftId })
          .from(uploads)
          .where(
            inArray(
              uploads.draftId,
              rows.map((row) => row.id),
            ),
          )
          .orderBy(asc(uploads.id));
  return rows.map(({ bodyHtml, updatedAt, ...row }) => ({
    id: row.id,
    kind: row.kind,
    conversationId: row.conversationId,
    html: bodyHtml,
    ...stored(row.recipients),
    subject: row.subject,
    mailboxId: row.mailboxId,
    leaveOutSignature: row.leaveOutSignature,
    version: row.version,
    updatedAt: updatedAt.toISOString(),
    files: files
      .filter((file) => file.draftId === row.id)
      .map(({ id, filename, size }) => ({ id, filename, size })),
  }));
}

/** Someone's own drafts: on one ticket, wherever it was merged to, or with null of new messages. */
export async function listDrafts(db: Executor, agentId: number, conversationId: number | null) {
  const where =
    conversationId === null
      ? eq(drafts.kind, 'new')
      : sql`${drafts.conversationId} = (
          select coalesce(${conversations.mergedIntoId}, ${conversations.id}) from ${conversations}
          where ${conversations.id} = ${conversationId})`;
  const rows = await db
    .select()
    .from(drafts)
    .where(and(eq(drafts.agentId, agentId), where))
    .orderBy(desc(drafts.updatedAt));
  return withFiles(db, rows);
}

/**
 * Saves on top of the version the writer started from, `base`, which is null for a new draft.
 * When that is not the latest version, nothing is saved and the latest one is returned as stale:
 * null if it has been sent or discarded. So an old tab cannot undo what was written in another.
 */
export function saveDraft(
  db: Executor,
  agentId: number,
  place: DraftPlace,
  { html, uploadIds, forwardOf, recipients, ...content }: DraftContent,
  { base, version = randomUUID() }: { base: string | null; version?: string },
): Promise<{ stale: boolean; draft: Draft | null }> {
  return db.transaction(async (tx) => {
    // The lock on the ticket makes two first saves take turns, and keeps a merge out.
    const on =
      'id' in place
        ? { id: place.id, kind: 'new' as const, conversationId: null }
        : { kind: place.kind, conversationId: await lockLive(tx, place.conversationId) };
    const [current] = await tx
      .select()
      .from(drafts)
      .where(
        and(
          eq(drafts.agentId, agentId),
          eq(drafts.kind, on.kind),
          on.conversationId === null
            ? eq(drafts.id, on.id)
            : eq(drafts.conversationId, on.conversationId),
        ),
      )
      .for('update');
    if ((current?.version ?? null) !== base) {
      return { stale: true, draft: current ? (await withFiles(tx, [current]))[0]! : null };
    }
    const people = forwardOf ? { ...(recipients ?? NOBODY), forwardOf } : recipients;
    const values = {
      ...content,
      recipients: people,
      bodyHtml: sanitizeHtml(html),
      version,
      updatedAt: sql`now()`,
    };
    const [saved] = current
      ? await tx.update(drafts).set(values).where(eq(drafts.id, current.id)).returning()
      : await tx
          .insert(drafts)
          .values({ ...values, ...on, agentId })
          .returning();
    await setDraftUploads(tx, agentId, saved!.id, uploadIds);
    return { stale: false, draft: (await withFiles(tx, [saved!]))[0]! };
  });
}

/** Refused, like a save, when there is a later version than the one being discarded. */
export function discardDraft(db: Executor, agentId: number, id: string, version: string) {
  return db.transaction(async (tx): Promise<{ stale: boolean; draft?: Draft }> => {
    const [row] = await tx
      .select()
      .from(drafts)
      .where(and(eq(drafts.id, id), eq(drafts.agentId, agentId)))
      .for('update');
    if (!row) return { stale: false };
    if (row.version !== version) {
      return { stale: true, draft: (await withFiles(tx, [row]))[0]! };
    }
    await remove(tx, id);
    return { stale: false };
  });
}

async function remove(tx: Tx, id: string) {
  await releaseUploads(tx, id);
  await tx.delete(drafts).where(eq(drafts.id, id));
}

/**
 * Removes the draft a message was written in, as part of sending it. Refused when it has changed
 * or gone, because then it was sent from another tab, or this is not the latest text.
 */
export async function finishDraft(tx: Tx, agentId: number | null, version: string | undefined) {
  if (version === undefined) return;
  const [row] = await tx
    .select({ id: drafts.id })
    .from(drafts)
    .where(and(eq(drafts.version, version), eq(drafts.agentId, agentId ?? 0)))
    .for('update');
  if (!row) throw new Rejected(strings.errors.draftChanged);
  await remove(tx, row.id);
}

/** Someone writing on both tickets gets the two texts in one draft, addressed as on the target. */
export async function mergeDrafts(tx: Tx, sourceId: number, targetId: number) {
  const moving = await tx.select().from(drafts).where(eq(drafts.conversationId, sourceId));
  for (const draft of moving) {
    const [there] = await tx
      .select({ id: drafts.id })
      .from(drafts)
      .where(
        and(
          eq(drafts.conversationId, targetId),
          eq(drafts.agentId, draft.agentId),
          eq(drafts.kind, draft.kind),
        ),
      );
    if (!there) {
      await tx.update(drafts).set({ conversationId: targetId }).where(eq(drafts.id, draft.id));
      continue;
    }
    await tx.update(uploads).set({ draftId: there.id }).where(eq(uploads.draftId, draft.id));
    await tx
      .update(drafts)
      .set({
        bodyHtml: sql`${drafts.bodyHtml} || ${draft.bodyHtml}`,
        version: randomUUID(),
        updatedAt: sql`now()`,
      })
      .where(eq(drafts.id, there.id));
    await tx.delete(drafts).where(eq(drafts.id, draft.id));
  }
}
