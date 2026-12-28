import { expect, it } from 'vitest';
import { parseSearch } from './search';

const word = (text: string) => ({ text, whole: false, excluded: false });

it.each([
  ['Brok printer', [[word('brok'), word('printer')]]],
  ['"ticket 77"', [[{ text: 'ticket 77', whole: true, excluded: false }]]],
  // As typed so far.
  ['"ticket 7', [[{ text: 'ticket 7', whole: true, excluded: false }]]],
  [
    'a -b -"c d"',
    [
      [
        { text: 'a', whole: true, excluded: false },
        { text: 'b', whole: true, excluded: true },
        { text: 'c d', whole: true, excluded: true },
      ],
    ],
  ],
  ['foo-bar or OR baz or', [[word('foo-bar')], [word('baz')]]],
  ['ada@example.org\0', [[word('ada@example.org')]]],
  [' - "" !! ', []],
  ['x or '.repeat(50), Array(10).fill([{ text: 'x', whole: true, excluded: false }])],
])('reads %j', (query, groups) => {
  expect(parseSearch(query)).toEqual(groups);
});
