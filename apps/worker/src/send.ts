import {
  type Db,
  mailboxes,
  messages,
  setSendStatus,
  type StoredFile,
  type StoredOutbound,
} from '@tilde/db';
import type { Storage } from '@tilde/storage';
import { sendOutcome, type SendResult } from '@tilde/transports';
import { Queue, UnrecoverableError, Worker, type ConnectionOptions } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import { openTransport } from '@tilde/mailboxes';
import { strings } from '@tilde/shared/strings';

export interface SenderDeps {
  db: Db;
  storage: Storage;
  secretKey: string | undefined;
  connection: ConnectionOptions;
  queueName?: string;
  /** How often the database is checked for messages that have no job. */
  sweepMs?: number;
  /** Automatic tries, and the first delay between them, which doubles each time. */
  attempts?: number;
  backoffMs?: number;
}

/** Held for as long as a message is being sent, and released by Postgres if the process dies. */
async function whileLocked(db: Db, messageId: number, work: () => Promise<void>) {
  await db.transaction(async (tx) => {
    const [row] = await tx.execute(
      sql`select pg_try_advisory_xact_lock(hashtextextended(${`send:${messageId}`}, 0)) as ok`,
    );
    if (row!.ok) await work();
  });
}

/** Read only now, so that a queued message is small and a retry sends the same bytes. */
function readFiles(storage: Storage, files: StoredFile[] = []) {
  return Promise.all(
    files.map(async ({ filename, contentType, storageKey }) => ({
      filename,
      contentType,
      content: await storage.get(storageKey),
    })),
  );
}

/**
 * Sends one queued message. Safe to call any number of times, from any number of workers:
 * only the call that moves it from queued to sending touches the mail server.
 * Throws if it should be tried again.
 */
export async function deliver(deps: SenderDeps, messageId: number, lastAttempt = false) {
  const { db, storage } = deps;
  let retry: string | undefined;
  await whileLocked(db, messageId, async () => {
    const claimed = await setSendStatus(db, messageId, ['queued'], 'sending', 'message.sending');
    if (!claimed) return;

    let outbound: StoredOutbound;
    let result: SendResult;
    let attempted = false;
    try {
      outbound = JSON.parse((await storage.get(claimed.rawMimeRef!)).toString()) as StoredOutbound;
      // By its From address: a merge may have moved the message to another mailbox's conversation.
      const [mailbox] = await db
        .select()
        .from(mailboxes)
        .where(eq(mailboxes.address, outbound.from.address));
      const transport = await openTransport(mailbox!, storage, deps.secretKey, db);
      const mail = { ...outbound, attachments: await readFiles(storage, outbound.attachments) };
      attempted = true;
      result = await transport.send(mail);
    } catch (error) {
      // Nothing can have left if we never got as far as sending.
      const outcome = attempted ? sendOutcome(error) : 'permanent';
      const detail = { error: (error as Error).message.slice(0, 500) };
      if (outcome === 'retry' && !lastAttempt) {
        retry = detail.error;
        await setSendStatus(db, messageId, ['sending'], 'queued', 'message.retrying', detail);
      } else {
        const reason = outcome === 'unknown' ? 'delivery_unknown' : 'refused';
        const failure = { reason, ...detail };
        await setSendStatus(db, messageId, ['sending'], 'failed', 'message.failed', failure);
      }
      return;
    }

    // "failed" too: if the lock was lost mid-send, what really happened wins.
    const from = ['sending', 'failed'] as const;
    const { providerMessageId, rejected } = result;
    if (rejected.length === 0) {
      await setSendStatus(
        db,
        messageId,
        [...from],
        'sent',
        'message.sent',
        {},
        { providerMessageId },
      );
      return;
    }
    // Some recipients have it. A retry must reach only the others.
    const rawMimeRef = await storage.put(
      'outbox',
      Buffer.from(JSON.stringify({ ...outbound, envelopeTo: rejected })),
    );
    const detail = { reason: 'partially_refused', rejected };
    const changes = { rawMimeRef, providerMessageId };
    await setSendStatus(db, messageId, [...from], 'failed', 'message.failed', detail, changes);
  });
  if (retry) throw new Error(retry);
}

/** Fails messages left in "sending" by a process that died. They are never resent unasked. */
async function failInterrupted(db: Db) {
  const stuck = await db
    .select({ id: messages.id })
    .from(messages)
    .where(eq(messages.sentStatus, 'sending'));
  for (const { id } of stuck) {
    await whileLocked(db, id, async () => {
      await setSendStatus(db, id, ['sending'], 'failed', 'message.failed', {
        reason: 'delivery_unknown',
        error: strings.errors.sendInterrupted,
      });
    });
  }
}

export function startSender(deps: SenderDeps) {
  const { db, connection, queueName = 'send', sweepMs = 5000 } = deps;
  const { attempts = 5, backoffMs = 30_000 } = deps;
  const queue = new Queue(queueName, { connection });
  // Each send holds a database connection for its lock, so stay well under the pool size.
  const worker = new Worker<{ messageId: number }>(
    queueName,
    async (job) => {
      if (!Number.isSafeInteger(job.data.messageId)) throw new UnrecoverableError('Invalid job');
      await deliver(deps, job.data.messageId, job.attemptsMade + 1 >= attempts);
    },
    { connection, concurrency: 3 },
  );

  // The database is the record of what is to be sent. Jobs are keyed by message, so adding
  // one that exists (waiting, delayed or running) does nothing.
  async function sweep() {
    await failInterrupted(db);
    const queued = await db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.sentStatus, 'queued'));
    for (const { id } of queued) {
      await queue.add(
        'send',
        { messageId: id },
        {
          jobId: `send-${id}`,
          attempts,
          backoff: { type: 'exponential', delay: backoffMs },
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
    }
  }

  const report = (error: Error) => console.error('Sender error:', error.message);
  worker.on('error', report);
  queue.on('error', report);
  let sweeping: Promise<void> | undefined;
  const tick = () => {
    sweeping ??= sweep()
      .catch(report)
      .finally(() => (sweeping = undefined));
  };
  const timer = setInterval(tick, sweepMs);
  tick();

  return async () => {
    clearInterval(timer);
    await sweeping;
    await worker.close();
    await queue.close();
  };
}
