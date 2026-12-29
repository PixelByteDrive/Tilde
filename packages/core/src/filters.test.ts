import { describe, expect, it } from 'vitest';
import { filterValue, type MailFilterEntry, screen } from './filters';

const block = (value: string): MailFilterEntry => ({ list: 'block', value });
const allow = (value: string): MailFilterEntry => ({ list: 'allow', value });

describe('filterValue', () => {
  it('takes an address or a domain, however it is typed', () => {
    expect(filterValue(' Ada@Example.ORG ')).toBe('ada@example.org');
    expect(filterValue('Example.org')).toBe('example.org');
    expect(filterValue('@example.org')).toBe('example.org');
  });

  it('refuses anything else', () => {
    for (const bad of ['', 'ada', 'ada@', '@', 'a b@example.org', 'exa mple.org', '.org', 'a.b.']) {
      expect(filterValue(bad)).toBeNull();
    }
  });
});

describe('screen', () => {
  it('lets everyone but the listed in, in blocklist mode', () => {
    const entries = [block('spam@example.net'), block('junk.example'), allow('ada@example.org')];
    expect(screen(['ada@example.org'], entries, 'block')).toBeNull();
    expect(screen(['spam@example.net'], entries, 'block')).toEqual({ entry: 'spam@example.net' });
    expect(screen(['other@example.net'], entries, 'block')).toBeNull();
  });

  it('covers a domain and its subdomains, and nothing that only looks like it', () => {
    const entries = [block('junk.example')];
    expect(screen(['a@junk.example'], entries, 'block')).not.toBeNull();
    expect(screen(['a@mail.junk.example'], entries, 'block')).not.toBeNull();
    expect(screen(['a@notjunk.example'], entries, 'block')).toBeNull();
    expect(screen(['a@junk.example.org'], entries, 'block')).toBeNull();
  });

  it('lets only the listed in, in allowlist mode', () => {
    const entries = [allow('example.org'), block('ada@example.org')];
    // The blocklist is not the current one, so it does not count.
    expect(screen(['ada@example.org'], entries, 'allow')).toBeNull();
    expect(screen(['eve@example.net'], entries, 'allow')).toEqual({ entry: null });
    expect(screen([], entries, 'allow')).toEqual({ entry: null });
  });

  it('counts a match on any of the addresses, as for a contact form', () => {
    const senders = ['noreply@form.example', 'visitor@example.org'];
    expect(screen(senders, [block('visitor@example.org')], 'block')).not.toBeNull();
    expect(screen(senders, [allow('visitor@example.org')], 'allow')).toBeNull();
  });
});
