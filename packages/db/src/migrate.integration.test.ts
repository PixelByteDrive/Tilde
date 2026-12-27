import { loadConfig } from '@tilde/shared/config';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from './client';
import { migrateDb, pendingMigrations } from './migrate';

const name = `tilde_test_${randomUUID().replaceAll('-', '')}`;
let admin: Db;
let db: Db;

const tables = async () => {
  const rows = await db.execute(
    sql`select count(*)::int as n from information_schema.tables
        where table_schema in ('public', 'drizzle')`,
  );
  return rows[0]!.n;
};

beforeAll(async () => {
  const url = new URL(loadConfig().databaseUrl);
  admin = createDb(url.href);
  await admin.execute(sql.raw(`create database ${name}`));
  url.pathname = name;
  db = createDb(url.href);
});

afterAll(async () => {
  await db.$client.end();
  await admin.execute(sql.raw(`drop database if exists ${name}`));
  await admin.$client.end();
});

describe('migrations', () => {
  it('lists what would run on an empty database without changing it', async () => {
    const pending = await pendingMigrations(db);
    expect(pending[0]!.tag).toBe('0000_init');
    expect(pending[0]!.sql.join()).toContain('CREATE TABLE');
    expect(await tables()).toBe(0);
  });

  it('can be run by several processes at once', async () => {
    const expected = (await pendingMigrations(db)).map((m) => m.tag);
    const applied = await Promise.all([migrateDb(db), migrateDb(db), migrateDb(db)]);
    expect(applied.flat()).toEqual(expected);
    expect(await pendingMigrations(db)).toEqual([]);
  });

  it('refuses a database that a newer version has migrated', async () => {
    await db.execute(
      sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('later', 9e12)`,
    );
    await expect(migrateDb(db)).rejects.toThrow('newer version of Tilde');
    await expect(pendingMigrations(db)).rejects.toThrow('newer version of Tilde');
  });
});
