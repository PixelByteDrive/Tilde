/** Which senders a mailbox lets in. */

/** `block`: everyone but the blocklist. `allow`: only the allowlist. */
export const FILTER_MODES = ['block', 'allow'] as const;
export type FilterMode = (typeof FILTER_MODES)[number];

export interface MailFilterEntry {
  /** Which of the two lists it is on. Only the list of the current mode counts. */
  list: FilterMode;
  /** An address, or a domain, which covers its subdomains. Lowercased. */
  value: string;
}

const LABEL = '[^\\s@.<>()\\[\\]",;:]+';
const DOMAIN = new RegExp(`^(${LABEL}\\.)*${LABEL}$`);
const ADDRESS = new RegExp(`^[^\\s@<>()\\[\\]",;:]+@(${LABEL}\\.)*${LABEL}$`);

/** What someone typed, as it is stored. Null if it is neither an address nor a domain. */
export function filterValue(typed: string): string | null {
  const value = typed.trim().toLowerCase().replace(/^@/, '');
  if (value.length > 320) return null;
  if (value.includes('@')) return ADDRESS.test(value) ? value : null;
  // A single word is far more likely a mistake than a whole top-level domain.
  return value.includes('.') && DOMAIN.test(value) ? value : null;
}

function matches(value: string, address: string) {
  if (value.includes('@')) return address === value;
  const domain = address.slice(address.lastIndexOf('@') + 1);
  return domain === value || domain.endsWith(`.${value}`);
}

/**
 * Null lets the mail in. Otherwise it is held, with the blocklist entry that caught it, or null
 * for a sender who is not on the allowlist. `senders` are lowercased.
 */
export function screen(
  senders: string[],
  entries: MailFilterEntry[],
  mode: FilterMode,
): { entry: string | null } | null {
  const hit = entries.find((e) => e.list === mode && senders.some((s) => matches(e.value, s)));
  if (mode === 'block') return hit ? { entry: hit.value } : null;
  return hit ? null : { entry: null };
}
