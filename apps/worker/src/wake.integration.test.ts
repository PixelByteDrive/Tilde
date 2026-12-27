import { randomUUID } from 'node:crypto';
import { createConversation, getConversation, snoozeConversation } from '@tilde/db';
import { createTestDb } from '../../../packages/db/src/testing';
import { loadConfig } from '@tilde/shared/config';
import { Queue } from 'bullmq';
import { expect, it, vi } from 'vitest';
import { startWakeJob } from './wake';

it('wakes a due conversation through the repeating job', async () => {
  const test = await createTestDb();
  const connection = { url: loadConfig().redisUrl };
  const queueName = `test-wake-${randomUUID()}`;
  let close: (() => Promise<void>) | undefined;
  try {
    const { id } = await createConversation(test.db, { subject: 'S', ...(await test.seed()) });
    await snoozeConversation(test.db, id, new Date(Date.now() + 500));
    close = await startWakeJob({ db: test.db, connection, queueName, everyMs: 100 });

    await vi.waitFor(
      async () => expect(await getConversation(test.db, id)).toMatchObject({ status: 'open' }),
      { timeout: 5000, interval: 100 },
    );
  } finally {
    await close?.();
    const queue = new Queue(queueName, { connection });
    await queue.obliterate({ force: true });
    await queue.close();
    await test.drop();
  }
});
