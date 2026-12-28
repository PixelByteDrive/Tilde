import { expect, it } from 'vitest';
import { add, complete, recipients } from './recipients';

it('adds what is typed, once, and leaves the rest in the box', () => {
  const typing = recipients({ to: ['ada@example.org'] });
  typing.typed.to = 'Ada@example.org, Bob <bob@example.org>, carol@';
  const { next, rest } = add(typing, 'to');
  expect(next.to).toEqual(['ada@example.org', 'bob@example.org']);
  expect(next.typed.to).toBe('carol@');
  expect(rest).toBe('carol@');
});

it('moves someone added to another box, so that Bcc hides them', () => {
  const start = recipients({ to: ['ada@example.org'], cc: ['eve@example.org'] });
  expect(add(start, 'bcc', 'eve@example.org').next).toMatchObject({
    cc: [],
    bcc: ['eve@example.org'],
  });
});

it('is complete with a To address and nothing unreadable, added or still typed', () => {
  const start = recipients();
  expect(complete(start)).toBeNull();
  start.typed.to = 'ada@example.org';
  expect(complete(start)).toEqual({ to: ['ada@example.org'], cc: [], bcc: [] });
  start.typed.cc = 'bob@';
  expect(complete(start)).toBeNull();
});
