import { Rejected } from '@tilde/core';
import { and, eq, gt, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { strings } from '@tilde/shared/strings';
import type { Executor } from './client';
import { agents, apiKeys, passwordResets, sessions } from './schema';

const SESSION_DAYS = 14;
const RESET_HOURS = 24;
/** How soon the sign-in screen may send the same person another link. */
const RESET_PAUSE_MINUTES = 5;
/**
 * The hash of someone who has access but has not chosen a password yet. No password matches
 * it. No hash at all means that their access was taken away.
 */
export const UNSET_PASSWORD = `${'0'.repeat(32)}:${'0'.repeat(128)}`;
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
  if (password.length < 12) throw new Rejected(strings.errors.shortPassword, 400);
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}

export async function createAgent(
  db: Executor,
  { email, name, password, role }: { email: string; name: string; password?: string; role?: Role },
) {
  const passwordHash = password === undefined ? UNSET_PASSWORD : await hashPassword(password);
  const [agent] = await db
    .insert(agents)
    .values({ email: email.trim().toLowerCase(), name, passwordHash, role })
    .returning({ id: agents.id, email: agents.email, name: agents.name, role: agents.role });
  return agent!;
}

/** Also signs them out everywhere, in case someone else knew the old password. */
export async function setPassword(db: Executor, who: string | number, password: string) {
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const [agent] = await tx
      .update(agents)
      .set({ passwordHash })
      .where(
        typeof who === 'number' ? eq(agents.id, who) : eq(agents.email, who.trim().toLowerCase()),
      )
      .returning({ id: agents.id });
    if (!agent)
      throw new Rejected(
        typeof who === 'number'
          ? strings.errors.agentNotFound(who)
          : strings.errors.noAgentWithEmail(who),
        404,
      );
    await tx.delete(sessions).where(eq(sessions.agentId, agent.id));
    await tx.delete(passwordResets).where(eq(passwordResets.agentId, agent.id));
  });
}

/** A new link's token, which replaces any earlier one. */
export function createPasswordReset(db: Executor, agentId: number) {
  const token = newToken();
  return db.transaction(async (tx) => {
    await tx.delete(passwordResets).where(eq(passwordResets.agentId, agentId));
    await tx.insert(passwordResets).values({
      tokenHash: hash(token),
      agentId,
      expiresAt: new Date(Date.now() + RESET_HOURS * 3_600_000),
    });
    return token;
  });
}

/**
 * For the sign-in screen, where anyone can ask. Null for an unknown address, for someone whose
 * access was taken away, and for someone who was sent a link a moment ago.
 */
export async function requestPasswordReset(db: Executor, email: string) {
  const [agent] = await db
    .select({ id: agents.id, name: agents.name, email: agents.email })
    .from(agents)
    .where(and(eq(agents.email, email.trim().toLowerCase()), isNotNull(agents.passwordHash)));
  if (!agent) return null;
  const age = `${RESET_HOURS * 60 - RESET_PAUSE_MINUTES} minutes`;
  const [recent] = await db
    .select({ id: passwordResets.agentId })
    .from(passwordResets)
    .where(
      and(
        eq(passwordResets.agentId, agent.id),
        gt(passwordResets.expiresAt, sql`now() + ${age}::interval`),
      ),
    );
  return recent ? null : { ...agent, token: await createPasswordReset(db, agent.id) };
}

/** Sets the password a link was sent for, and signs them out everywhere. */
export async function resetPassword(db: Executor, token: string, password: string) {
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    // Deleting is what claims the link, so it cannot be used twice at once.
    const [link] = await tx
      .delete(passwordResets)
      .where(
        and(eq(passwordResets.tokenHash, hash(token)), gt(passwordResets.expiresAt, sql`now()`)),
      )
      .returning({ agentId: passwordResets.agentId });
    if (!link) throw new Rejected(strings.errors.badResetLink, 400);
    await tx.update(agents).set({ passwordHash }).where(eq(agents.id, link.agentId));
    await tx.delete(sessions).where(eq(sessions.agentId, link.agentId));
  });
}

/** Lets someone back in. They still have to choose a password. */
export async function restoreAccess(db: Executor, agentId: number) {
  await db
    .update(agents)
    .set({ passwordHash: UNSET_PASSWORD })
    .where(and(eq(agents.id, agentId), isNull(agents.passwordHash)));
}

/** Returns a session token, or null. Takes as long for an unknown email as for a wrong password. */
export async function login(db: Executor, email: string, password: string) {
  const [agent] = await db
    .select()
    .from(agents)
    .where(eq(agents.email, email.trim().toLowerCase()));
  const [salt, expected] = (agent?.passwordHash ?? UNSET_PASSWORD).split(':');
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
  if (rows.length === 0) throw new Rejected(strings.errors.keyNotFound(id), 404);
}

/** Locks the admins, so two changes at once cannot both think another admin stays. */
async function isLastAdmin(tx: Executor, agentId: number) {
  const admins = await tx
    .select({ id: agents.id })
    .from(agents)
    // An invited admin cannot sign in yet, so does not count.
    .where(and(eq(agents.role, 'admin'), ne(agents.passwordHash, UNSET_PASSWORD)))
    .for('update');
  return admins.length === 1 && admins[0]!.id === agentId;
}

/**
 * Ends their sessions and keys, and stops them signing in until they get a new password. What
 * they wrote and are assigned to stays.
 */
export function removeAccess(db: Executor, agentId: number) {
  return db.transaction(async (tx) => {
    if (await isLastAdmin(tx, agentId)) throw new Rejected(strings.errors.lastAdminAccess);
    const [row] = await tx
      .update(agents)
      .set({ passwordHash: null })
      .where(eq(agents.id, agentId))
      .returning({ id: agents.id });
    if (!row) throw new Rejected(strings.errors.agentNotFound(agentId), 404);
    await tx.delete(sessions).where(eq(sessions.agentId, agentId));
    await tx.delete(passwordResets).where(eq(passwordResets.agentId, agentId));
    await tx
      .update(apiKeys)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(apiKeys.agentId, agentId), isNull(apiKeys.revokedAt)));
  });
}

/** There is always at least one admin left who can sign in, once there is one. */
export function setRole(db: Executor, agentId: number, role: Role) {
  return db.transaction(async (tx) => {
    if (role !== 'admin' && (await isLastAdmin(tx, agentId))) {
      throw new Rejected(strings.errors.lastAdminRole);
    }
    const [row] = await tx
      .update(agents)
      .set({ role })
      .where(eq(agents.id, agentId))
      .returning({ id: agents.id, role: agents.role });
    if (!row) throw new Rejected(strings.errors.agentNotFound(agentId), 404);
    return row;
  });
}
