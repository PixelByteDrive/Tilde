import { Rejected } from '@tilde/core';
import { MAX_FILES, MAX_MESSAGE_BYTES } from '@tilde/shared/files';
import { strings } from '@tilde/shared/strings';
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { Db, Executor, Tx } from './client';
import { attachments, uploads } from './schema';

/** A file whose bytes are in storage, on an earlier message or just uploaded. */
export type StoredFile = Pick<
  typeof attachments.$inferSelect,
  'filename' | 'contentType' | 'size' | 'storageKey'
>;

/** A person, or an integration key, which belongs to nobody. */
export type UploadOwner = { agentId: number } | { apiKeyId: number };

export interface ChosenUploads {
  owner: UploadOwner;
  ids: number[];
}

/** What a message can carry. Both add up to one list on it. */
export interface OutgoingFiles {
  uploads?: ChosenUploads;
  /** Already in storage, such as those of a message sent on. They are not copied. */
  files?: StoredFile[];
}

/** An upload in a draft is kept until it is sent. Any other goes after this long. */
const UNUSED_HOURS = 24;

const ownedBy = (owner: UploadOwner) =>
  'agentId' in owner ? eq(uploads.agentId, owner.agentId) : eq(uploads.apiKeyId, owner.apiKeyId);

export const uploadFields = { id: uploads.id, filename: uploads.filename, size: uploads.size };

export async function addUpload(db: Executor, owner: UploadOwner, file: StoredFile) {
  const [row] = await db
    .insert(uploads)
    .values({ ...owner, ...file })
    .returning(uploadFields);
  return row!;
}

function checkFit(files: { size: number }[]) {
  if (files.length > MAX_FILES) throw new Rejected(strings.files.tooMany, 413);
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_MESSAGE_BYTES) {
    throw new Rejected(strings.files.tooLargeTogether, 413);
  }
}

/** The files to go on a message, in order. Uploads among them cannot be used again. */
export async function takeFiles(tx: Tx, { uploads: chosen, files = [] }: OutgoingFiles) {
  const ids = [...new Set(chosen?.ids)];
  let taken: StoredFile[] = [];
  if (chosen && ids.length > 0) {
    const rows = await tx
      .delete(uploads)
      .where(and(inArray(uploads.id, ids), ownedBy(chosen.owner)))
      .returning();
    if (rows.length !== ids.length) throw new Rejected(strings.files.gone, 404);
    taken = ids.map((id) => {
      const { filename, contentType, size, storageKey } = rows.find((row) => row.id === id)!;
      return { filename, contentType, size, storageKey };
    });
  }
  const all = [...files, ...taken];
  checkFit(all);
  return all;
}

export async function attachFiles(tx: Tx, messageId: number, files: StoredFile[]) {
  if (files.length > 0) {
    await tx.insert(attachments).values(files.map((file) => ({ ...file, messageId })));
  }
}

/** Lets go of a draft's files, except those in `keep`. They stay usable for a day. */
export async function releaseUploads(tx: Tx, draftId: string, keep: number[] = []) {
  await tx
    .update(uploads)
    .set({ draftId: null, lastUsedAt: sql`now()` })
    .where(
      and(
        eq(uploads.draftId, draftId),
        keep.length > 0 ? sql`not ${inArray(uploads.id, keep)}` : undefined,
      ),
    );
}

/** Makes these the files of a draft. They have to be its writer's, and in no other draft. */
export async function setDraftUploads(tx: Tx, agentId: number, draftId: string, ids: number[]) {
  await releaseUploads(tx, draftId, ids);
  if (ids.length === 0) return;
  const rows = await tx
    .update(uploads)
    .set({ draftId })
    .where(
      and(
        inArray(uploads.id, ids),
        eq(uploads.agentId, agentId),
        sql`coalesce(${uploads.draftId}, ${draftId}) = ${draftId}`,
      ),
    )
    .returning(uploadFields);
  if (rows.length !== new Set(ids).size) throw new Rejected(strings.files.gone, 404);
  checkFit(rows);
}

/**
 * Removes uploads that nobody sent or kept in a draft. The rows go last and stay locked until
 * then, so a file is never left behind unlisted, nor taken from under a message being sent.
 */
export function takeUnusedUploads(
  db: Db,
  remove: (storageKey: string) => Promise<void>,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const before = new Date(now.getTime() - UNUSED_HOURS * 3_600_000);
    const rows = await tx
      .select({
        id: uploads.id,
        storageKey: uploads.storageKey,
        shared: sql<boolean>`exists (
          select 1 from ${attachments} as a where a.storage_key = ${uploads}.storage_key)`,
      })
      .from(uploads)
      .where(and(isNull(uploads.draftId), lt(uploads.lastUsedAt, before)))
      .limit(500)
      .for('update', { skipLocked: true });
    for (const row of rows) if (!row.shared) await remove(row.storageKey);
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) await tx.delete(uploads).where(inArray(uploads.id, ids));
    return ids.length;
  });
}
