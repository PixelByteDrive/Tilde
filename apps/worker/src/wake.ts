import { type Db, wakeDueConversations } from '@tilde/db';
import { type ConnectionOptions, Queue, Worker } from 'bullmq';

export const WAKE_QUEUE = 'wake';

/** Wakes due conversations on a repeating job. Returns a function that stops it. */
export async function startWakeJob({
  db,
  connection,
  queueName = WAKE_QUEUE,
  everyMs = 60_000,
}: {
  db: Db;
  connection: ConnectionOptions;
  queueName?: string;
  everyMs?: number;
}) {
  const queue = new Queue(queueName, { connection });
  queue.on('error', (error) => console.error('Wake queue error:', error.message));
  // The scheduler id is shared, so any number of workers still make one job per interval.
  await queue.upsertJobScheduler(
    'wake-due',
    { every: everyMs },
    { name: 'wake-due', opts: { removeOnComplete: true, removeOnFail: 100 } },
  );
  const worker = new Worker(queueName, async () => wakeDueConversations(db), { connection });
  worker.on('error', (error) => console.error('Wake worker error:', error.message));
  worker.on('failed', (_job, error) => console.error('Wake job failed:', error.message));

  return async () => {
    await worker.close();
    await queue.close();
  };
}
