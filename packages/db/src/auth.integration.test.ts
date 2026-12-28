import { afterAll, beforeAll, expect, it } from 'vitest';
import { createAgent, findSession, login, setPassword } from './auth';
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
