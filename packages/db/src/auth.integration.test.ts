import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  createAgent,
  createPasswordReset,
  findSession,
  login,
  requestPasswordReset,
  resetPassword,
  setPassword,
} from './auth';
import { sql } from 'drizzle-orm';
import { passwordResets } from './schema';
import { createTestDb, type TestDb } from './testing';

let test: TestDb;

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(() => test.drop());

it('a new password replaces the old one and ends their sessions', async () => {
  const { db } = test;
  const email = 'ann@example.com';
  await createAgent(db, { email, name: 'Ann', password: 'the first password' });
  const session = (await login(db, email, 'the first password'))!;

  await expect(setPassword(db, email, 'short')).rejects.toThrow('12 characters');
  await expect(setPassword(db, 'bob@example.com', 'the second password')).rejects.toThrow(
    'No agent',
  );
  expect(await findSession(db, session)).not.toBeNull();

  await setPassword(db, ' Ann@Example.com ', 'the second password');
  expect(await findSession(db, session)).toBeNull();
  expect(await login(db, email, 'the first password')).toBeNull();
  expect(await login(db, email, 'the second password')).not.toBeNull();
});

it('sends one link at a time from the sign-in screen, and a link lasts a day', async () => {
  const email = 'cleo@example.com';
  const { id } = await createAgent(test.db, { email, name: 'Cleo' });
  expect(await login(test.db, email, '')).toBeNull();

  expect(await requestPasswordReset(test.db, ' Cleo@Example.com ')).toMatchObject({ id });
  expect(await requestPasswordReset(test.db, email)).toBeNull();

  const token = await createPasswordReset(test.db, id);
  await test.db.update(passwordResets).set({ expiresAt: sql`now() - interval '1 second'` });
  await expect(resetPassword(test.db, token, 'a long enough password')).rejects.toThrow('expired');
});
