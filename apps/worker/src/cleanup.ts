import { type Db, takeUnusedUploads } from '@tilde/db';
import type { FileStorage } from '@tilde/storage';

/** Removes files that were uploaded and never sent. Returns a function that stops it. */
export function startCleanup(
  { db, storage }: { db: Db; storage: FileStorage },
  everyMs = 60 * 60_000,
) {
  let cleaning: Promise<void> | undefined;
  const tick = () => {
    cleaning ??= takeUnusedUploads(db, (key) => storage.remove(key))
      .then(() => {})
      .catch((error: Error) => console.error(`Cannot remove unused uploads: ${error.name}`))
      .finally(() => (cleaning = undefined));
  };
  const timer = setInterval(tick, everyMs);
  tick();
  return async () => {
    clearInterval(timer);
    await cleaning;
  };
}
