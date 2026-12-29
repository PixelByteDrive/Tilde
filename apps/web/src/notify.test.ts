import type { Notification } from '@tilde/shared';
import { expect, it } from 'vitest';
import { summarize } from './notify';

const item = (id: number, over: Partial<Notification> = {}): Notification => ({
  id,
  kind: 'new',
  conversationId: id,
  subject: `Subject ${id}`,
  customer: 'Priya',
  by: null,
  ...over,
});

it('says who and what, in the order things happened', () => {
  const shown = summarize([
    item(3, { kind: 'assigned', by: 'Bob' }),
    item(2, { kind: 'answer' }),
    item(1),
  ]);
  expect(shown.map(({ title, body }) => [title, body])).toEqual([
    ['New ticket from Priya', 'Subject 1'],
    ['Priya answered', 'Subject 2'],
    ['Bob assigned you a ticket', 'Subject 3'],
  ]);
  expect(shown[2]).toMatchObject({ conversationId: 3, tag: 'event-3' });
});

it('names a ticket once, by the last thing that happened on it', () => {
  const shown = summarize([
    item(5, { kind: 'answer', conversationId: 9 }),
    item(4, { kind: 'assigned', conversationId: 9 }),
  ]);
  expect(shown).toMatchObject([{ title: 'Priya answered', tag: 'event-5' }]);
});

it('makes one of many', () => {
  const items = [
    ...[9, 8, 7].map((id) => item(id)),
    item(6, { kind: 'answer' }),
    item(5, { kind: 'assigned' }),
  ];
  expect(summarize(items)).toEqual([
    {
      title: '5 tickets need a look',
      body: '3 new, 1 answer, 1 assigned to you',
      tag: 'event-9',
    },
  ]);
});
