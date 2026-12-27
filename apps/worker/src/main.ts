import { loadConfig } from '@tilde/shared/config';
import { createSystemWorker } from './worker';

const worker = createSystemWorker({ url: loadConfig().redisUrl });
worker.on('error', (error) => console.error('Worker error:', error.message));
await worker.waitUntilReady();
console.log('Worker connected to Redis');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void worker.close().then(() => process.exit(0)));
}
