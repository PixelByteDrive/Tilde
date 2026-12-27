import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decideThread, parseEmail, type ThreadContext } from './index';

const dir = new URL('../../../fixtures/eml/', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, dir));

interface Expected {
  attach?: number;
  via?: string;
  needsReview?: boolean;
  new?: number[];
  automated?: string;
}
const expected = JSON.parse(read('expected.json').toString()) as Record<string, Expected>;

const at = (day: string) => new Date(`${day}T12:00:00Z`);
const stored = (rfcMessageId: string, conversationId: number, day: string) => ({
  rfcMessageId,
  conversationId,
  lastMessageAt: at(day),
});

/** What the database would hold when each fixture arrives. */
const context: ThreadContext = {
  mailboxAddress: 'support@example.com',
  secret: 'test-secret',
  now: at('2026-12-23'),
  known: [
    stored('<q1@mail.gmail.com>', 1, '2026-12-20'),
    stored('<out-1@support.example.com>', 1, '2026-12-20'),
    stored('<q2@SA1PR09MB1234.namprd09.prod.outlook.com>', 2, '2026-12-22'),
    stored('<out-2@support.example.com>', 2, '2026-12-22'),
  ],
  candidates: [
    {
      conversationId: 1,
      subject: 'Printer will not connect',
      participants: ['ada@example.org'],
      lastMessageAt: at('2026-12-20'),
    },
    {
      conversationId: 3,
      subject: 'Password reset',
      participants: ['ada@example.org'],
      lastMessageAt: at('2026-08-01'),
    },
  ],
};

describe('fixture corpus', () => {
  it('has an expectation for every .eml file', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.eml'));
    expect(files.map((f) => f.slice(0, -4)).sort()).toEqual(Object.keys(expected).sort());
  });

  it.each(Object.entries(expected))('%s', async (name, want) => {
    const email = await parseEmail(read(`${name}.eml`));
    expect(email.automated).toBe(want.automated ?? null);
    expect(decideThread(email, context)).toEqual(
      want.attach === undefined
        ? { action: 'new', suggestions: want.new }
        : {
            action: 'attach',
            conversationId: want.attach,
            via: want.via,
            needsReview: want.needsReview ?? false,
          },
    );
  });
});
