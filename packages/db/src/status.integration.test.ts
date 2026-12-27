import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createConversation } from './conversations';
import * as s from './schema';
import { changeStatus } from './status';
import { createTestDb, type TestDb } from './testing';

let test: TestDb;
beforeAll(async () => {
  test = await createTestDb();
});
afterAll(() => test?.drop());

it('changes status and records an event only when something changed', async () => {
  const { db } = test;
  const { mailboxId, customerId } = await test.seed();
  const { id } = await createConversation(db, { subject: 'S', mailboxId, customerId });

  await changeStatus(db, id, { type: 'inbound' });
  await changeStatus(db, id, { type: 'close' });
  expect(await changeStatus(db, id, { type: 'inbound' })).toMatchObject({ status: 'open' });
  await expect(changeStatus(db, id, { type: 'wake' })).rejects.toThrow('Cannot wake');

  const written = await db
    .select()
    .from(s.events)
    .where(eq(s.events.type, 'conversation.status_changed'));
  expect(written.map((e) => e.payload.to)).toEqual(['closed', 'open']);
});
