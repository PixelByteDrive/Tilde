import { Rejected } from '@tilde/core';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Executor } from './client';
import { agents, apiKeys, sessions } from './schema';

const SESSION_DAYS = 14;
const newToken = () => randomBytes(32).toString('base64url');
/** Tokens are long and random, so a plain hash is enough. Passwords are not. */
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );

export type Role = (typeof agents.$inferSelect)['role'];

async function hashPassword(password: string) {
  if (password.length < 12) throw new Rejected('A password needs at least 12 characters', 400);
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}

export async function createAgent(
  db: Executor,
  { email, name, password, role }: { email: string; name: string; password: string; role?: Role },
) {
  const passwordHash = await hashPassword(password);
  const [agent] = await db
    .insert(agents)
    .values({ email: email.trim().toLowerCase(), name, passwordHash, role })
    .returning({ id: agents.id, email: agents.email, name: agents.name, role: agents.role });
  return agent!;
}

/** Also signs them out everywhere, in case someone else knew the old password. */
export async function setPassword(db: Executor, email: string, password: string) {
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const [agent] = await tx
      .update(agents)
      .set({ passwordHash })
      .where(eq(agents.email, email.trim().toLowerCase()))
      .returning({ id: agents.id });
    if (!agent) throw new Rejected(`No agent with email ${email}`, 404);
    await tx.delete(sessions).where(eq(sessions.agentId, agent.id));
  });
}

/** Returns a session token, or null. Takes as long for an unknown email as for a wrong password. */
export async function login(db: Executor, email: string, password: string) {
  const [agent] = await db
    .select()
    .from(agents)
    .where(eq(agents.email, email.trim().toLowerCase()));
  const [salt, expected] = (agent?.passwordHash ?? `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(
    ':',
  );
  const actual = await derive(password, Buffer.from(salt!, 'hex'));
  if (!timingSafeEqual(actual, Buffer.from(expected!, 'hex')) || !agent) return null;

  const token = newToken();
  await db.insert(sessions).values({
    tokenHash: hash(token),
    agentId: agent.id,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000),
  });
  return token;
}

export async function findSession(db: Executor, token: string) {
  const [session] = await db
    .select({ agentId: sessions.agentId, role: agents.role })
    .from(sessions)
    .innerJoin(agents, eq(agents.id, sessions.agentId))
    .where(and(eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, sql`now()`)));
  return session ?? null;
}

export async function logout(db: Executor, token: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, hash(token)));
}

/** The returned `key` cannot be recovered later. A null agent makes an integration key. */
export async function createApiKey(
  db: Executor,
  { name, agentId, rateLimit }: { name: string; agentId: number | null; rateLimit?: number },
) {
  const key = `tilde_${newToken()}`;
  const [row] = await db
    .insert(apiKeys)
    .values({ name, agentId, rateLimit, keyHash: hash(key) })
    .returning({ id: apiKeys.id });
  return { id: row!.id, key };
}

export async function findApiKey(db: Executor, key: string) {
  const [row] = await db
    .select({
      id: apiKeys.id,
      agentId: apiKeys.agentId,
      rateLimit: apiKeys.rateLimit,
      role: agents.role,
    })
    .from(apiKeys)
    .leftJoin(agents, eq(agents.id, apiKeys.agentId))
    .where(and(eq(apiKeys.keyHash, hash(key)), isNull(apiKeys.revokedAt)));
  return row ?? null;
}

export async function revokeApiKey(db: Executor, id: number) {
  const rows = await db
    .update(apiKeys)
    .set({ revokedAt: sql`now()` })
    .where(eq(apiKeys.id, id))
    .returning({ id: apiKeys.id });
  if (rows.length === 0) throw new Rejected(`Key ${id} not found`, 404);
}

/** There is always at least one admin left, once there is one. */
export function setRole(db: Executor, agentId: number, role: Role) {
  return db.transaction(async (tx) => {
    // Lock the admins, so two demotions cannot both think the other one stays.
    const admins = await tx
      .select({ id: agents.id })
      .from(agents)
      .where(eq(agents.role, 'admin'))
      .for('update');
    if (role !== 'admin' && admins.length === 1 && admins[0]!.id === agentId) {
      throw new Rejected('The last admin cannot be made an agent');
    }
    const [row] = await tx
      .update(agents)
      .set({ role })
      .where(eq(agents.id, agentId))
      .returning({ id: agents.id, role: agents.role });
    if (!row) throw new Rejected(`Agent ${agentId} not found`, 404);
    return row;
  });
}
