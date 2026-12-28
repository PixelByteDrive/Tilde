import { createDb } from '@tilde/db';
import { MAIL_ARRIVED } from '@tilde/mailboxes';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage } from '@tilde/storage';
import { Redis } from 'ioredis';
import { startCleanup } from './cleanup';
import { startIngest } from './ingest';
import { startRules } from './rules';
import { startSender } from './send';
import { startWakeJob } from './wake';
import { startWebhooks } from './webhooks';

const config = loadConfig();
const db = createDb(config.databaseUrl);
const connection = { url: config.redisUrl };
const deps = { db, storage: diskStorage(config.storageDir), secretKey: config.secretKey };

const stops = [await startWakeJob({ db, connection }), startRules(deps), startCleanup(deps)];
// Mail needs the key to read mailbox passwords, so without it those jobs stay off.
if (config.secretKey) {
  const ingest = startIngest(deps);
  // The API publishes here when a webhook says that mail has arrived.
  const arrivals = new Redis(config.redisUrl);
  arrivals.on('message', (_channel, mailboxId) => ingest.sync(Number(mailboxId)));
  await arrivals.subscribe(MAIL_ARRIVED);
  stops.push(
    async () => arrivals.disconnect(),
    ingest,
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
