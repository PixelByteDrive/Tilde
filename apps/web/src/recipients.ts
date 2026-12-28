import { readAddresses } from '@tilde/shared/addresses';

export const FIELDS = ['to', 'cc', 'bcc'] as const;
export type RecipientField = (typeof FIELDS)[number];
export type Addresses = Record<RecipientField, string[]>;

export interface Recipients extends Addresses {
  /** What is in each box and not added yet. */
  typed: Record<RecipientField, string>;
}

export const recipients = (addresses: Partial<Addresses> = {}): Recipients => ({
  to: [],
  cc: [],
  bcc: [],
  ...addresses,
  typed: { to: '', cc: '', bcc: '' },
});

/** Adds what is typed in one box. Whatever is not an address stays there. */
export function add(all: Recipients, field: RecipientField, text = all.typed[field]) {
  const { addresses, rest } = readAddresses(text);
  const next = { ...all, typed: { ...all.typed, [field]: rest } };
  // Someone already in another box is moved, so that adding to Bcc really hides them.
  for (const f of FIELDS) next[f] = all[f].filter((a) => f === field || !addresses.includes(a));
  next[field] = [...new Set([...next[field], ...addresses])];
  return { next, added: addresses, rest };
}

/**
 * Who to send to, counting what is typed and not added yet. Null while a box holds something
 * that is not an address, or nobody is on To.
 */
export function complete(all: Recipients): Addresses | null {
  const { to, cc, bcc, typed } = FIELDS.reduce((value, field) => add(value, field).next, all);
  if (to.length === 0 || Object.values(typed).some(Boolean)) return null;
  return { to, cc, bcc };
}
