import * as s from '@tilde/db';
import { addWebhook, changeStatus, createConversation, retryDeadDeliveries } from '@tilde/db';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { deliverDue } from './webhooks';

const secretKey = 'k'.repeat(32);
let test: TestDb;
let url: string;
/** Status codes to answer with, first first. Then 200. */
let answers: number[] = [];
let received: { id: string; signature: string; body: string }[] = [];

const server = createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    received.push({
      id: String(request.headers['tilde-event-id']),
      signature: String(request.headers['tilde-signature']),
      body,
    });
    response.writeHead(answers.shift() ?? 200).end();
  });
});

beforeAll(async () => {
  test = await createTestDb();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
});
afterAll(async () => {
  server.close();
  await test?.drop();
});
beforeEach(async () => {
  await test.db.delete(s.webhooks);
  await test.db.delete(s.events);
  answers = [];
  received = [];
});

async function closeSomething() {
  const { mailboxId, customerId } = await test.seed();
  const { id } = await createConversation(test.db, { subject: 'S', mailboxId, customerId });
  await changeStatus(test.db, id, { type: 'close' });
}

const deliver = () => deliverDue(test.db, secretKey, { backoffMs: 0, maxAttempts: 3 });

it('retries after a 500 and the receiver ends up with the event once', async () => {
  const { secret } = await addWebhook(test.db, secretKey, { url });
  answers = [500];
  await closeSomething();

  await deliver();
  await deliver();
  await deliver();

  expect(received).toHaveLength(2);
  expect(new Set(received.map((r) => r.id)).size).toBe(1);
  const { signature, body } = received[1]!;
  const [, timestamp, mac] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(signature)!;
  expect(mac).toBe(createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex'));
  expect(JSON.parse(body)).toMatchObject({
    id: Number(received[0]!.id),
    type: 'conversation.status_changed',
    data: { to: 'closed' },
  });
});

it('sends only the event types a webhook asked for', async () => {
  await addWebhook(test.db, secretKey, { url, eventTypes: ['message.inbound'] });
  await closeSomething();
  await deliver();
  expect(received).toHaveLength(0);
});

it('dead-letters after the last attempt, and can be retried by hand', async () => {
  await addWebhook(test.db, secretKey, { url });
  answers = [500, 500, 500];
  await closeSomething();
  for (let i = 0; i < 5; i += 1) await deliver();
  expect(received).toHaveLength(3);
  const [dead] = await test.db.select().from(s.webhookDeliveries);
  expect(dead).toMatchObject({ attempts: 3, deliveredAt: null, lastError: 'HTTP 500' });
  expect(dead!.failedAt).not.toBeNull();

  await expect(retryDeadDeliveries(test.db)).resolves.toBe(1);
  await deliver();
  expect(received).toHaveLength(4);
});

it('times retries by the database clock, even when the worker clock runs ahead', async () => {
  await addWebhook(test.db, secretKey, { url });
  answers = [500];
  await closeSomething();
  const later = Date.now() + 1000;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
  try {
    await deliver();
    await deliver();
  } finally {
    clock.mockRestore();
  }
  expect(received).toHaveLength(2);
});
