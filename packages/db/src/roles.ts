import { Rejected } from '@tilde/core';
import { type Permission, PERMISSIONS, permissionsOf } from '@tilde/shared/permissions';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { strings } from '@tilde/shared/strings';
import type { Executor } from './client';
import { agents, apiKeys, roles } from './schema';

/** A role's id, or the name of a built-in one. */
export type RoleRef = number | 'admin' | 'agent';

const matching = (role: RoleRef) =>
  typeof role === 'number' ? eq(roles.id, role) : eq(roles.builtIn, role);

export async function getRole(db: Executor, role: RoleRef) {
  const [found] = await db.select().from(roles).where(matching(role));
  if (!found) throw new Rejected(strings.errors.roleNotFound(role), 404);
  return found;
}

/** Whatever the case. For the command line, where people type names. */
export async function findRoleByName(db: Executor, name: string) {
  const [found] = await db
    .select()
    .from(roles)
    .where(eq(sql`lower(${roles.name})`, name.trim().toLowerCase()));
  if (!found) throw new Rejected(strings.errors.roleNotFound(name), 404);
  return found;
}

/** Revoked keys do not count: nobody can use them again. */
const uses = sql<number>`(
  (select count(*) from ${agents} a where a.role_id = ${roles}.id) +
  (select count(*) from ${apiKeys} k where k.role_id = ${roles}.id and k.revoked_at is null)
)::int`;

/** The built-in ones first, then in the order they were made. */
export async function listRoles(db: Executor) {
  const rows = await db
    .select({
      id: roles.id,
      name: roles.name,
      builtIn: roles.builtIn,
      permissions: roles.permissions,
      uses,
    })
    .from(roles)
    .orderBy(asc(roles.id));
  return rows.map((role) => ({ ...role, permissions: permissionsOf(role) }));
}

/** In the listed order and without repeats. */
const tidy = (permissions: Permission[]) => PERMISSIONS.filter((p) => permissions.includes(p));

export async function createRole(
  db: Executor,
  { name, permissions }: { name: string; permissions: Permission[] },
) {
  const [role] = await db
    .insert(roles)
    .values({ name, permissions: tidy(permissions) })
    .returning({ id: roles.id });
  return role!;
}

/** Takes effect at once, because every request reads the role again. */
export function updateRole(
  db: Executor,
  id: number,
  { name, permissions }: { name?: string; permissions?: Permission[] },
) {
  return db.transaction(async (tx) => {
    const role = await getRole(tx, id);
    if (role.builtIn === 'admin') throw new Rejected(strings.errors.adminRoleFixed);
    if (role.builtIn && name !== undefined && name !== role.name) {
      throw new Rejected(strings.errors.builtInRoleName);
    }
    await tx
      .update(roles)
      .set({
        name: name ?? role.name,
        ...(permissions && { permissions: tidy(permissions) }),
      })
      .where(eq(roles.id, id));
  });
}

export function deleteRole(db: Executor, id: number) {
  return db.transaction(async (tx) => {
    const role = (await listRoles(tx)).find((r) => r.id === id);
    if (!role) throw new Rejected(strings.errors.roleNotFound(id), 404);
    if (role.builtIn) throw new Rejected(strings.errors.builtInRoleStays);
    if (role.uses > 0) throw new Rejected(strings.errors.roleInUse(role.uses));
    await tx
      .update(apiKeys)
      .set({ roleId: null })
      .where(and(eq(apiKeys.roleId, id), isNotNull(apiKeys.revokedAt)));
    // Anyone given the role a moment ago stops this, through the foreign key.
    await tx.delete(roles).where(eq(roles.id, id));
  });
}
