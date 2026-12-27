import { claimDeliveries, type Db, fanOutEvents, recordDelivery } from '@tilde/db';
import { decrypt } from '@tilde/storage';
import { createHmac } from 'node:crypto';

interface Retry {
  backoffMs?: number;
  maxAttempts?: number;
}

/**
 * Sends everything due. Delivery is at least once: a receiver drops repeats by event id.
 * The signature is HMAC-SHA256 of "<timestamp>.<body>".
 */
export async function deliverDue(
  db: Db,
  secretKey: string,
  { backoffMs = 30_000, maxAttempts = 8 }: Retry = {},
) {
  while ((await fanOutEvents(db)) > 0);
  const due = await claimDeliveries(db);
  await Promise.all(
    due.map(async ({ delivery, webhook, event }) => {
      let error: string | null = null;
      try {
        const secret = decrypt(Buffer.from(webhook.secretSealed, 'base64'), secretKey).toString();
        const { id, type, createdAt, payload } = event;
        const body = JSON.stringify({ id, type, createdAt, data: payload });
        const timestamp = Math.floor(Date.now() / 1000);
        const mac = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
        const response = await fetch(webhook.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Tilde-Event-Id': String(id),
            'Tilde-Signature': `t=${timestamp},v1=${mac}`,
          },
          body,
          // A redirect could send signed mail contents somewhere nobody chose.
          redirect: 'manual',
          signal: AbortSignal.timeout(10_000),
        });
        await response.body?.cancel();
        if (!response.ok) error = `HTTP ${response.status}`;
      } catch (cause) {
        error = (cause as Error).message.slice(0, 500);
      }
      const giveUp = delivery.attempts >= maxAttempts;
      const delay = giveUp ? null : backoffMs * 2 ** (delivery.attempts - 1);
      await recordDelivery(db, delivery.id, error, delay);
    }),
  );
  return due.length;
}

export function startWebhooks(db: Db, secretKey: string, everyMs = 2000) {
  let running: Promise<unknown> | undefined;
  const tick = () => {
    running ??= deliverDue(db, secretKey)
      .catch((error: Error) => console.error(`Webhooks failed: ${error.name}`))
      .finally(() => (running = undefined));
  };
  const timer = setInterval(tick, everyMs);
  tick();
  return async () => {
    clearInterval(timer);
    await running;
  };
}
