import { Worker, type ConnectionOptions } from 'bullmq';

export const SYSTEM_QUEUE = 'system';

export function createSystemWorker(connection: ConnectionOptions, queueName = SYSTEM_QUEUE) {
  return new Worker(
    queueName,
    async (job) => {
      if (job.name !== 'ping') throw new Error(`Unknown job: ${job.name}`);
      return 'pong';
    },
    { connection },
  );
}
