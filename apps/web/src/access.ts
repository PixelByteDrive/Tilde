import type { Role } from '@tilde/shared';
import type { Permission } from '@tilde/shared/permissions';
import { strings } from '@tilde/shared/strings';
import { createContext, useContext } from 'react';

const Access = createContext<ReadonlySet<Permission>>(new Set());
export const AccessProvider = Access.Provider;

/**
 * Whether whoever is signed in may do something, to leave out what they cannot use. This only
 * keeps the screen tidy: the API is what refuses.
 */
export function useCan() {
  const allowed = useContext(Access);
  return (permission: Permission) => allowed.has(permission);
}

export const roleName = (role: Role) => (role.builtIn ? strings.roles[role.builtIn] : role.name);

const Admin = createContext(false);
export const AdminProvider = Admin.Provider;
/** For what only admins may do, which no permission covers. */
export const useAdmin = () => useContext(Admin);
