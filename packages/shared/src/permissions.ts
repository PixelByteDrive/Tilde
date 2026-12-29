/**
 * Everything a role can allow, in the order it is shown. Whoever can sign in reads every
 * ticket; these are about what they may change.
 *
 * Accounts, roles, mailboxes and rules are not here, because they are for admins only: whoever
 * holds one could use it to get the rest (password links are sent through a mailbox, and rules
 * act without being limited by anyone's role).
 *
 * When a new entry covers something people could already do, add it to the existing roles in a
 * migration, or an upgrade takes it away from them.
 */
export const PERMISSIONS = [
  /** Anything a customer receives: replies, new tickets, forwarding, and sending again. */
  'tickets.reply',
  'tickets.note',
  'tickets.assign',
  /** Resolve, reopen and snooze. */
  'tickets.status',
  /** Into spam and trash, and back out. */
  'tickets.discard',
  /** Tags, subject and language, and saying that the threading is right. */
  'tickets.edit',
  /** Merge and split. */
  'tickets.merge',
  'customers.edit',
  'macros.manage',
  'views.share',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** For work nobody in particular is doing, such as rules, which only an admin can set up. */
export const EVERYTHING: ReadonlySet<Permission> = new Set(PERMISSIONS);

interface Granting {
  builtIn: 'admin' | 'agent' | null;
  permissions: readonly string[];
}

/** What a role allows. For admins that is everything, including what later versions add. */
export const permissionsOf = (role: Granting): Permission[] =>
  PERMISSIONS.filter((p) => role.builtIn === 'admin' || role.permissions.includes(p));
