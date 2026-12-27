import { loadConfig } from '@tilde/shared/config';
import { createDb, migrateDb } from './client';

const db = createDb(loadConfig().databaseUrl);
try {
  await migrateDb(db);
  console.log('Database is up to date');
} finally {
  await db.$client.end();
}
