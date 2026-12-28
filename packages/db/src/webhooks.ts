import { Rejected } from '@tilde/core';
import { encrypt } from '@tilde/storage';
import { and, asc, eq, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { strings } from '@tilde/shared/strings';
import type { Executor } from './client';
import { events, webhookDeliveries, webhooks } from './schema';

/** How long a claimed delivery is left alone, in case the worker sending it dies. */
const LEASE_MS = 60_000;

export async function addWebhook(
  db: Executor,
  secretKey: string | undefined,
  { url, eventTypes = [] }: { url: string; eventTypes?: string[] },
) {
  if (!['http:', 'https:'].includes(URL.parse(url)?.protocol ?? '')) {
    throw new Rejected(strings.errors.webhookAddress, 400);
  }
  const secret = randomBytes(32).toString('hex');
  const secretSealed = encrypt(Buffer.from(secret), secretKey).toString('base64');
  const [row] = await db
    .insert(webhooks)
    .values({ url, eventTypes, secretSealed })
    .returning({ id: webhooks.id });
  return { id: row!.id, secret };
}

/** Turns new events into one delivery for each webhook that wants them. */
export function fanOutEvents(db: Executor, batch = 100) {
  return db.transaction(async (tx) => {
    const fresh = await tx
      .select({ id: events.id, type: events.type })
      .from(events)
      .where(isNull(events.deliveredAt))
      .orderBy(asc(events.id))
      .limit(batch)
      .for('update', { skipLocked: true });
    if (fresh.length === 0) return 0;
    const hooks = await tx.select().from(webhooks).where(eq(webhooks.enabled, true));
    for (const event of fresh) {
      const wanting = hooks.filter(
        (hook) => hook.eventTypes.length === 0 || hook.eventTypes.includes(event.type),
      );
      if (wanting.length > 0) {
        await tx
          .insert(webhookDeliveries)
          .values(wanting.map((hook) => ({ webhookId: hook.id, eventId: event.id })))
          .onConflictDoNothing();
      }
      await tx
        .update(events)
        .set({ deliveredAt: sql`now()` })
        .where(eq(events.id, event.id));
    }
    return fresh.length;
  });
}

/** A time from now on the database's clock, which is the one that says what is due. */
const fromNow = (ms: number) => sql`now() + ${ms} * interval '1 millisecond'`;

/** Takes due deliveries for this worker, counting the attempt before it is made. */
export function claimDeliveries(db: Executor, batch = 10) {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ delivery: webhookDeliveries, webhook: webhooks, event: events })
      .from(webhookDeliveries)
      .innerJoin(webhooks, eq(webhooks.id, webhookDeliveries.webhookId))
      .innerJoin(events, eq(events.id, webhookDeliveries.eventId))
      .where(
        and(
          isNull(webhookDeliveries.deliveredAt),
          isNull(webhookDeliveries.failedAt),
          lte(webhookDeliveries.nextAttemptAt, sql`now()`),
          eq(webhooks.enabled, true),
        ),
      )
      .orderBy(asc(webhookDeliveries.eventId))
      .limit(batch)
      .for('update', { of: webhookDeliveries, skipLocked: true });
    for (const { delivery } of due) {
      delivery.attempts += 1;
      await tx
        .update(webhookDeliveries)
        .set({
          attempts: delivery.attempts,
          nextAttemptAt: fromNow(LEASE_MS),
        })
        .where(eq(webhookDeliveries.id, delivery.id));
    }
    return due;
  });
}

/** Null error means delivered. A null delay gives up on it. */
export async function recordDelivery(
  db: Executor,
  id: number,
  error: string | null,
  retryInMs: number | null = null,
) {
  await db
    .update(webhookDeliveries)
    .set(
      error === null
        ? { deliveredAt: sql`now()`, lastError: null }
        : retryInMs === null
          ? { failedAt: sql`now()`, lastError: error }
          : { nextAttemptAt: fromNow(retryInMs), lastError: error },
    )
    .where(eq(webhookDeliveries.id, id));
}

export async function retryDeadDeliveries(db: Executor) {
  const rows = await db
    .update(webhookDeliveries)
    .set({ failedAt: null, attempts: 0, nextAttemptAt: sql`now()` })
    .where(isNotNull(webhookDeliveries.failedAt))
    .returning({ id: webhookDeliveries.id });
  return rows.length;
}
