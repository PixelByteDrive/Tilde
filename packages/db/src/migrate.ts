import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Db, Executor } from './client';

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));

export interface Migration {
  tag: string;
  /** The statements it would run. */
  sql: string[];
}

/** What has not been applied yet. Only reads, so it is safe against a live database. */
export async function pendingMigrations(db: Executor): Promise<Migration[]> {
  const [table] = await db.execute(
    sql`select to_regclass('drizzle.__drizzle_migrations') is not null as present`,
  );
  let applied = 0;
  if (table!.present) {
    const [row] = await db.execute(
      sql`select max(created_at) as last from drizzle.__drizzle_migrations`,
    );
    applied = Number(row!.last ?? 0);
  }
  const files = readMigrationFiles({ migrationsFolder });
  if (applied > (files.at(-1)?.folderMillis ?? 0)) {
    // Older code would run against tables it does not understand.
    throw new Error(
      'This database was upgraded by a newer version of Tilde. Upgrade Tilde, or restore a backup.',
    );
  }
  const journal = JSON.parse(readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8')) as {
    entries: { tag: string; when: number }[];
  };
  return files
    .filter((file) => file.folderMillis > applied)
    .map((file) => ({
      tag: journal.entries.find((entry) => entry.when === file.folderMillis)!.tag,
      sql: file.sql,
    }));
}

/** Applies what is pending and returns its names. Processes starting together take turns. */
export function migrateDb(db: Db): Promise<string[]> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('tilde:migrate', 0))`);
    const pending = await pendingMigrations(db);
    if (pending.length) await migrate(db, { migrationsFolder });
    return pending.map((migration) => migration.tag);
  });
}
