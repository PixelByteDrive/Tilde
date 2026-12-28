import { describe, expect, it } from 'vitest';
import { isReplyAddress, replyAddress, replyHeaders, verifyReplyAddress } from './index';

const mailbox = 'support@example.com';

describe('reply token', () => {
  const address = replyAddress(mailbox, 42, 'secret');

  it('round-trips, ignoring case', () => {
    expect(address).toMatch(/^support\+t-42-[0-9a-f]{16}@example\.com$/);
    expect(verifyReplyAddress(address.toUpperCase(), mailbox, 'secret')).toBe(42);
  });

  it('rejects another id, secret or mailbox', () => {
    expect(verifyReplyAddress(address.replace('t-42', 't-43'), mailbox, 'secret')).toBeNull();
    expect(verifyReplyAddress(address, mailbox, 'other')).toBeNull();
    expect(verifyReplyAddress(address, 'sales@example.com', 'secret')).toBeNull();
    expect(verifyReplyAddress(address.replace('.com', '.net'), mailbox, 'secret')).toBeNull();
  });

  it('is recognised by its form, whatever key signed it', () => {
    expect(isReplyAddress(address, mailbox)).toBe(true);
    expect(isReplyAddress(address, 'sales@example.com')).toBe(false);
    expect(isReplyAddress('support+t-shirts@example.com', mailbox)).toBe(false);
    expect(isReplyAddress(mailbox, mailbox)).toBe(false);
  });

  it('is left off when the local part would exceed 64 characters', () => {
    const long = `${'a'.repeat(50)}@example.com`;
    expect(replyAddress(long, 42, 'secret')).toBe(long);
  });

  it('refuses an empty secret', () => {
    expect(() => replyAddress(mailbox, 42, '')).toThrow('secret');
  });
});

describe('replyHeaders', () => {
  const options = { mailboxAddress: mailbox, conversationId: 7, secret: 'secret' };

  it('continues the thread with a new Message-ID', () => {
    const headers = replyHeaders({ ...options, chain: ['<a@x>', '<b@x>'] });
    expect(headers.messageId).toMatch(/^<[0-9a-f-]{36}@example\.com>$/);
    expect(headers.inReplyTo).toBe('<b@x>');
    expect(headers.references).toEqual(['<a@x>', '<b@x>']);
    expect(headers.replyTo).toContain('+t-7-');
  });

  it('keeps the first and latest ids of a long thread', () => {
    const chain = Array.from({ length: 50 }, (_, i) => `<${i}@x>`);
    const { references } = replyHeaders({ ...options, chain });
    expect(references).toHaveLength(20);
    expect(references[0]).toBe('<0@x>');
    expect(references.at(-1)).toBe('<49@x>');
  });

  it('starts a thread when there is no history', () => {
    const headers = replyHeaders({ ...options, chain: [] });
    expect(headers.inReplyTo).toBeUndefined();
    expect(headers.references).toEqual([]);
  });
});
