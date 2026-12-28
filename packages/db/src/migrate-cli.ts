import { loadConfig } from '@tilde/shared/config';
import { parseArgs } from 'node:util';
import { strings } from '@tilde/shared/strings';
import { createDb } from './client';
import { migrateDb, pendingMigrations } from './migrate';

const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' } } });
const db = createDb(loadConfig().databaseUrl);
try {
  if (values['dry-run']) {
    const pending = await pendingMigrations(db);
    for (const { tag, sql } of pending) console.log(`-- ${tag}\n${sql.join('\n').trim()}\n`);
    console.log(strings.migrate.pending(pending.length));
  } else {
    const applied = await migrateDb(db);
    console.log(
      applied.length ? strings.migrate.applied(applied.join(', ')) : strings.migrate.upToDate,
    );
  }
} catch (error) {
  const { message } = ((error as Error).cause ?? error) as Error;
  console.error(message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
