import { randomUUID } from 'node:crypto';
import { loadConfig } from '@tilde/shared/config';
import { Queue, QueueEvents } from 'bullmq';
import { expect, it } from 'vitest';
import { createSystemWorker } from './worker';

it('processes a job through Redis', async () => {
  const connection = { url: loadConfig().redisUrl };
  const name = `test-${randomUUID()}`;
  const queue = new Queue(name, { connection });
  const events = new QueueEvents(name, { connection });
  const worker = createSystemWorker(connection, name);
  try {
    await events.waitUntilReady();
    const job = await queue.add('ping', {});
    await expect(job.waitUntilFinished(events, 5000)).resolves.toBe('pong');
  } finally {
    await worker.close();
    await events.close();
    await queue.obliterate({ force: true });
    await queue.close();
  }
});
