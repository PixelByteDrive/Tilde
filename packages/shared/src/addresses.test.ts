import { describe, expect, it } from 'vitest';
import { isAddress, readAddresses } from './addresses';

describe('isAddress', () => {
  it.each([
    'ada@example.org',
    "o'hara+x@mail.example.org",
    'r&d@example.org',
    'jörg@bücher.example',
  ])('accepts %s', (address) => expect(isAddress(address)).toBe(true));

  it.each([
    '',
    'ada',
    'ada@',
    'ada@example',
    'unknown-sender@invalid',
    'a@b@example.org',
    'a@example.org,b@example.org',
    'Ada <ada@example.org>',
    'ada@example.org\nBcc: eve@example.org',
    `${'a'.repeat(320)}@example.org`,
  ])('refuses %j', (address) => expect(isAddress(address)).toBe(false));
});

describe('readAddresses', () => {
  it('takes addresses however they were pasted', () => {
    expect(
      readAddresses(
        'Ada@Example.org; "Hopper, Grace" <grace@example.org> Bob <bob@example.org>\neve@x.io,',
      ),
    ).toEqual({
      addresses: ['ada@example.org', 'grace@example.org', 'bob@example.org', 'eve@x.io'],
      rest: '',
    });
  });

  it('gives back what is not an address, and repeats nothing', () => {
    expect(readAddresses('ada@example.org, bob@, ADA@example.org')).toEqual({
      addresses: ['ada@example.org'],
      rest: 'bob@',
    });
  });
});
