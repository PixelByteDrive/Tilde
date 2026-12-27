import { loadConfig } from '@tilde/shared/config';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { createDb } from './client';
import { migrateDb } from './migrate';
import { customers, mailboxes } from './schema';

/** A throwaway migrated database, for integration tests. */
export async function createTestDb() {
  const name = `tilde_test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(loadConfig().databaseUrl);
  const admin = createDb(url.href);
  await admin.execute(sql.raw(`create database ${name}`));
  url.pathname = name;
  const db = createDb(url.href);
  await migrateDb(db);

  return {
    db,
    url: url.href,
    async seed() {
      const tag = randomUUID();
      const [mailbox] = await db
        .insert(mailboxes)
        .values({ address: `support-${tag}@example.com`, transportType: 'smtp-imap' })
        .returning();
      const [customer] = await db
        .insert(customers)
        .values({ primaryEmail: `ada-${tag}@example.org` })
        .returning();
      return { mailboxId: mailbox!.id, customerId: customer!.id };
    },
    async drop() {
      await db.$client.end();
      await admin.execute(sql.raw(`drop database if exists ${name}`));
      await admin.$client.end();
    },
  };
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;
