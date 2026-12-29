import type { Permission } from '@tilde/shared/permissions';
import { strings } from '@tilde/shared/strings';

/** A request the rules of the desk turn down. Its message is safe to show the caller. */
export class Rejected extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 413 | 502 = 409,
  ) {
    super(message);
    this.name = 'Rejected';
  }
}

/** Stops here unless `permission` is among those someone has. */
export function mustAllow(permissions: ReadonlySet<Permission>, permission: Permission) {
  if (permissions.has(permission)) return;
  throw new Rejected(strings.errors.notAllowed(strings.permissions[permission].name), 403);
}
