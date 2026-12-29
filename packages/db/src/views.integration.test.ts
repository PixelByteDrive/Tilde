import { DEFAULT_VIEWS } from '@tilde/core';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './testing';
import { MAX_UNREAD, notificationsFor } from './notifications';
import * as s from './schema';
import { countView, createView, listViews, queryView, searchConversations } from './views';

const SEEDED = 100_000;
let test: TestDb;
let ann: number;
let bob: number;

beforeAll(async () => {
  test = await createTestDb();
  const { db } = test;
  const { mailboxId, customerId } = await test.seed();
  [ann, bob] = (
    await db
      .insert(s.agents)
      .values([
        { email: 'ann@example.com', name: 'Ann' },
        { email: 'bob@example.com', name: 'Bob' },
      ])
      .returning()
  ).map((a) => a.id) as [number, number];

  // Mostly closed history, as a real desk has, and some open work shared out three ways.
  await db.execute(sql`
    insert into conversations
      (subject, status, mailbox_id, customer_id, last_message_at, snoozed_until)
    select 'Ticket ' || n,
      (case when n % 20 = 0 then 'open' when n % 997 = 0 then 'snoozed'
        when n % 1009 = 0 then 'spam' when n % 1013 = 0 then 'trash' else 'closed' end)
        ::conversation_status,
      ${mailboxId}::bigint, ${customerId}::bigint,
      timestamptz '2026-01-01' + n * interval '1 minute',
      case when n % 20 <> 0 and n % 997 = 0 then now() + interval '1 day' end
    from generate_series(1, ${sql.raw(String(SEEDED))}) as n`);
  await db.execute(sql`
    insert into conversation_assignees (conversation_id, agent_id)
    select id, case when id % 60 = 0 then ${ann}::bigint else ${bob}::bigint end
    from conversations where id % 60 = 0 or id % 40 = 0`);
  // A few are shared by both.
  await db.execute(sql`
    insert into conversation_assignees (conversation_id, agent_id)
    select id, ${bob}::bigint from conversations where id % 600 = 0`);
  await db.execute(sql`
    insert into messages (conversation_id, direction, author_customer_id, body_text)
    select id, 'inbound', customer_id,
      case when id = 4242 then 'the zeppelin is leaking' else 'printer trouble again' end
    from conversations`);
  await db.execute(sql`analyze`);
}, 120_000);
afterAll(() => test?.drop());

async function timed<T>(work: () => Promise<T>) {
  const start = performance.now();
  const result = await work();
  return { result, ms: performance.now() - start };
}

describe(`views over ${SEEDED} conversations`, () => {
  it.each(DEFAULT_VIEWS)('loads $name in under 300 ms', async ({ filters }) => {
    const load = () =>
      Promise.all([
        queryView(test.db, filters, { agentId: ann }),
        countView(test.db, filters, ann),
      ]);
    let fastest = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run++) {
      const { result, ms } = await timed(load);
      expect(result[0].items.length).toBeGreaterThan(0);
      fastest = Math.min(fastest, ms);
    }
    // Other integration files run alongside this benchmark, so use the warmed fastest run.
    expect(fastest).toBeLessThan(300);
  });

  it('looks for something to tell people in under 300 ms', async () => {
    const { result, ms } = await timed(() => notificationsFor(test.db, ann));
    expect(result.unread).toBe(MAX_UNREAD);
    expect(ms).toBeLessThan(300);
  });

  it('sorts by activity and pages without gaps or repeats', async () => {
    const filters = { status: ['open' as const] };
    const first = await queryView(test.db, filters, { agentId: ann, limit: 3 });
    const second = await queryView(test.db, filters, {
      agentId: ann,
      limit: 3,
      cursor: first.nextCursor!,
    });
    const ids = [...first.items, ...second.items].map((i) => i.id);
    expect(ids).toEqual([100000, 99980, 99960, 99940, 99920, 99900]);
  });

  it('separates unclaimed, mine and teammates, and marks unread', async () => {
    const [unclaimed, mine, theirs] = await Promise.all(
      DEFAULT_VIEWS.slice(0, 3).map((v) => queryView(test.db, v.filters, { agentId: ann })),
    );
    expect(unclaimed!.items.every((i) => i.assigneeNames.length === 0)).toBe(true);
    expect(mine!.items.every((i) => i.assigneeNames.includes('Ann'))).toBe(true);
    expect(mine!.items.every((i) => i.assigneeIds.includes(ann))).toBe(true);
    // Other tickets are those someone else has and I do not.
    expect(theirs!.items.every((i) => i.assigneeNames.join() === 'Bob')).toBe(true);
    const shared = await queryView(test.db, { assignee: bob }, { agentId: ann, limit: 200 });
    expect(shared.items.some((i) => i.assigneeNames.join() === 'Ann,Bob')).toBe(true);
    expect(mine!.items.every((i) => i.unread)).toBe(true);
    expect(await countView(test.db, { status: ['closed'] }, ann)).toEqual({
      count: 1000,
      capped: true,
    });
  });

  it('filters by tags, requiring all of them', async () => {
    const [a, b] = await test.db
      .insert(s.tags)
      .values([{ name: 'vip' }, { name: 'billing' }])
      .returning();
    await test.db.insert(s.conversationTags).values([
      { conversationId: 20, tagId: a!.id },
      { conversationId: 20, tagId: b!.id },
      { conversationId: 40, tagId: a!.id },
    ]);
    const found = await queryView(test.db, { tags: ['vip', 'billing'] }, { agentId: ann });
    expect(found.items.map((i) => i.id)).toEqual([20]);
  });

  it('searches subjects and bodies quickly', async () => {
    let fastest = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run++) {
      const { result, ms } = await timed(() =>
        searchConversations(test.db, 'zeppelin', { agentId: ann }),
      );
      expect(result.items.map((i) => i.id)).toEqual([4242]);
      fastest = Math.min(fastest, ms);
    }
    expect(fastest).toBeLessThan(300);
    const bySubject = await searchConversations(test.db, '"ticket 77"', { agentId: ann });
    expect(bySubject.items.map((i) => i.id)).toEqual([77]);
  });

  it('finds people, and words by how they begin, quickly', async () => {
    const [edith] = await test.db
      .insert(s.customers)
      .values({ primaryEmail: 'edith.c@example.org', name: 'Edith Clarke' })
      .returning();
    await test.db.insert(s.customers).values({ primaryEmail: 'g@navy.example', name: 'Grace' });
    const [mailbox] = await test.db.select().from(s.mailboxes);
    const [ticket, other] = await test.db
      .insert(s.conversations)
      .values(
        ['Broken scanner', 'Scanner question'].map((subject) => ({
          subject,
          mailboxId: mailbox!.id,
          customerId: edith!.id,
        })),
      )
      .returning();
    const [first, second] = [ticket!.id, other!.id];
    await test.db.insert(s.participants).values([
      { conversationId: first, address: 'g@navy.example', role: 'cc' },
      { conversationId: first, address: 'someone.new@example.net', role: 'to' },
    ]);
    const search = async (query: string) => {
      const { items } = await searchConversations(test.db, query, { agentId: ann });
      return items.map((i) => i.id).sort((x, y) => x - y);
    };

    expect(await search('Brok')).toEqual([first]);
    expect(await search('zepp leak')).toEqual([4242]);
    // A customer by name or address, and others on the ticket.
    for (const query of [
      'Edith',
      'clar',
      'clarke edith',
      '"Edith Clarke"',
      'edith.c@example.org',
    ]) {
      expect(await search(query), query).toEqual([first, second]);
    }
    for (const query of ['Grace', 'g@navy.example', 'someone.new@exam', 'new@example.net']) {
      expect(await search(query), query).toEqual([first]);
    }
    // Only the beginning of a word, and a quoted one in full.
    expect(await search('canner')).toEqual([]);
    expect(await search('"Brok"')).toEqual([]);
    expect(await search('"edith clar"')).toEqual([]);
    for (const query of ['zepp', 'Edith', 'edith.c@example.org']) {
      // The best of three, since other tests run at the same time.
      const runs = [];
      for (let n = 0; n < 3; n++) runs.push((await timed(() => search(query))).ms);
      expect(Math.min(...runs), query).toBeLessThan(300);
    }
    // What is excluded is excluded wherever it is found.
    expect(await search('scanner -broken')).toEqual([second]);
    expect(await search('scanner -grace')).toEqual([second]);
    expect(await search('edith -"scanner question"')).toEqual([first]);
    expect(await search('zeppelin or broken')).toEqual([4242, first]);
    // Nothing in a search is a pattern or an operator.
    for (const query of ['%', "it's", 'a\\', '(', 'foo:*', '!!', '&|', '-', '"', 'x\0y', '_dith']) {
      expect(await search(query), query).toEqual([]);
    }
  });

  it('shows shared views and your own, and refuses bad filters', async () => {
    await createView(test.db, { name: 'Shared', filters: {}, ownerId: null });
    await createView(test.db, { name: 'Bobs', filters: {}, ownerId: bob });
    expect((await listViews(test.db, ann)).map((v) => v.name)).toEqual(['Shared']);
    await expect(
      createView(test.db, { name: 'Bad', filters: { colour: 'red' }, ownerId: null }),
    ).rejects.toThrow();
  });
});
