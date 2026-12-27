import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import * as schema from './schema';

export function createDb(url: string) {
  const client = postgres(url, { onnotice: () => {} });
  return drizzle(client, { schema, casing: 'snake_case' });
}

export type Db = ReturnType<typeof createDb>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** A function taking this can run on its own or inside a caller's transaction. */
export type Executor = Db | Tx;

export function migrateDb(db: Db) {
  return migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
}
