import { loadConfig } from '@tilde/shared/config';
import { PERMISSIONS } from '@tilde/shared/permissions';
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
  it('keeps what everyone could do when roles became a table', async () => {
    const all = await pendingMigrations(db);
    const at = all.findIndex((m) => m.tag === '0009_roles');
    const run = async (migrations: typeof all) => {
      for (const statement of migrations.flatMap((m) => m.sql))
        await db.execute(sql.raw(statement));
    };
    await run(all.slice(0, at));
    await db.execute(sql`insert into agents (email, name, role) values
      ('boss@example.com', 'Boss', 'admin'), ('ann@example.com', 'Ann', 'agent')`);
    await db.execute(sql`insert into api_keys (agent_id, name, key_hash) values
      ((select id from agents where name = 'Ann'), 'hers', 'a'), (null, 'integration', 'b')`);
    await run(all.slice(at, at + 1));

    const people = await db.execute(sql`select a.name, r.built_in from agents a
      join roles r on r.id = a.role_id order by a.id`);
    expect(people.map((p) => p.built_in)).toEqual(['admin', 'agent']);
    const keys = await db.execute(sql`select k.name, r.built_in, r.permissions from api_keys k
      left join roles r on r.id = k.role_id order by k.id`);
    expect(keys.map((k) => k.built_in)).toEqual([null, 'agent']);
    // Everything but what only admins could do.
    const before = PERMISSIONS.filter((p) => p !== 'macros.manage' && p !== 'views.share');
    expect(keys[1]!.permissions).toEqual(before);

    await db.execute(sql`drop schema public cascade`);
    await db.execute(sql`create schema public`);
  });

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
