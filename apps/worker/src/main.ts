import { createDb } from '@tilde/db';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage } from '@tilde/storage';
import { startIngest } from './ingest';
import { startRules } from './rules';
import { startSender } from './send';
import { startWakeJob } from './wake';
import { startWebhooks } from './webhooks';

const config = loadConfig();
const db = createDb(config.databaseUrl);
const connection = { url: config.redisUrl };
const deps = { db, storage: diskStorage(config.storageDir), secretKey: config.secretKey };

const stops = [await startWakeJob({ db, connection }), startRules(deps)];
// Mail needs the key to read mailbox passwords, so without it those jobs stay off.
if (config.secretKey) {
  stops.push(
    startIngest(deps),
    startSender({ ...deps, connection }),
    startWebhooks(db, config.secretKey),
  );
} else {
  console.warn('TILDE_SECRET_KEY is not set: mail and webhooks are off');
}
console.log('Worker started');

async function shutdown() {
  await Promise.all(stops.map((stop) => stop()));
  await db.$client.end();
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void shutdown());
}
