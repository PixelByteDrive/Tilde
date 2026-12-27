import { loadConfig } from '@tilde/shared/config';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from './client';
import { migrateDb } from './migrate';
import {
  addMessage,
  createConversation,
  getConversation,
  markRead,
  mergeConversations,
  unreadConversationIds,
} from './conversations';
import * as s from './schema';

const name = `tilde_test_${randomUUID().replaceAll('-', '')}`;
const url = new URL(loadConfig().databaseUrl);
const admin = createDb(url.href);
let db: Db;
let mailboxId: number;
let customerId: number;

beforeAll(async () => {
  await admin.execute(sql.raw(`create database ${name}`));
  url.pathname = name;
  db = createDb(url.href);
  await migrateDb(db);
  const [mailbox] = await db
    .insert(s.mailboxes)
    .values({ address: 'support@example.com', transportType: 'smtp-imap' })
    .returning();
  const [customer] = await db
    .insert(s.customers)
    .values({ primaryEmail: 'ada@example.org' })
    .returning();
  mailboxId = mailbox!.id;
  customerId = customer!.id;
});

afterAll(async () => {
  await db?.$client.end();
  await admin.execute(sql.raw(`drop database if exists ${name}`));
  await admin.$client.end();
});

const conversation = (subject: string) =>
  createConversation(db, {
    subject,
    mailboxId,
    customerId,
    participants: [{ address: 'Ada@Example.org', role: 'from' }],
  });

const inbound = (conversationId: number, rfcMessageId: string) =>
  addMessage(db, conversationId, {
    direction: 'inbound',
    authorCustomerId: customerId,
    bodyText: rfcMessageId,
    rfcMessageId,
  });

const tag = async (conversationId: number, tagName: string) => {
  await db.insert(s.tags).values({ name: tagName }).onConflictDoNothing();
  const [row] = await db.select().from(s.tags).where(eq(s.tags.name, tagName));
  await db.insert(s.conversationTags).values({ conversationId, tagId: row!.id });
};

it('can run migrations again without changes', async () => {
  await expect(migrateDb(db)).resolves.not.toThrow();
});

describe('conversations', () => {
  it('creates and reads a conversation', async () => {
    const { id } = await conversation('Printer on fire');
    await inbound(id, '<one@example.org>');

    const found = await getConversation(db, id);
    expect(found).toMatchObject({ subject: 'Printer on fire', status: 'open', tags: [] });
    expect(found!.messages.map((m) => m.bodyText)).toEqual(['<one@example.org>']);
    expect(found!.participants).toMatchObject([{ address: 'ada@example.org', role: 'from' }]);
    expect(found!.lastMessageAt).toEqual(found!.messages[0]!.createdAt);
  });

  it('returns null for an unknown id', async () => {
    await expect(getConversation(db, 999_999)).resolves.toBeNull();
  });

  it('stores nothing for a duplicate Message-ID', async () => {
    const { id } = await conversation('Duplicate');
    await inbound(id, '<dup@example.org>');
    await expect(inbound(id, '<dup@example.org>')).rejects.toThrow();
    expect((await getConversation(db, id))!.messages).toHaveLength(1);
  });

  it('rejects an outbound message without a send status', async () => {
    const { id } = await conversation('Constraints');
    await expect(addMessage(db, id, { direction: 'outbound' })).rejects.toThrow();
  });

  it('merges messages, Message-IDs, participants and tags', async () => {
    const source = await conversation('Source');
    const target = await conversation('Target');
    await inbound(source.id, '<source@example.org>');
    await inbound(target.id, '<target@example.org>');
    await tag(source.id, 'billing');
    await tag(source.id, 'urgent');
    await tag(target.id, 'urgent');

    await mergeConversations(db, source.id, target.id);

    const merged = await getConversation(db, target.id);
    expect(merged!.messages).toHaveLength(2);
    expect(merged!.participants).toHaveLength(1);
    expect(merged!.tags).toEqual(['billing', 'urgent']);
    const ids = await db
      .select()
      .from(s.messageIds)
      .where(eq(s.messageIds.conversationId, target.id));
    expect(ids).toHaveLength(2);
    expect(await getConversation(db, source.id)).toMatchObject({
      status: 'closed',
      mergedIntoId: target.id,
      messages: [],
    });
  });

  it('follows merge chains for old links and new messages', async () => {
    const a = await conversation('A');
    const b = await conversation('B');
    const c = await conversation('C');
    await mergeConversations(db, a.id, b.id);
    await mergeConversations(db, b.id, c.id);

    expect((await getConversation(db, a.id))!.mergedIntoId).toBe(c.id);
    expect((await inbound(a.id, '<late@example.org>')).conversationId).toBe(c.id);
    await expect(mergeConversations(db, a.id, c.id)).rejects.toThrow('already been merged');
  });

  it('refuses to merge a conversation into itself', async () => {
    const { id } = await conversation('Self');
    await expect(mergeConversations(db, id, id)).rejects.toThrow('into itself');
  });
});

describe('unread markers', () => {
  const agent = async () => {
    const [row] = await db
      .insert(s.agents)
      .values({ email: `${randomUUID()}@example.com`, name: 'Agent' })
      .returning();
    return row!.id;
  };

  it('are kept per agent', async () => {
    const [ann, bob] = [await agent(), await agent()];
    const { id } = await conversation('Unread');
    const first = await inbound(id, '<unread-1@example.org>');

    await markRead(db, ann, id, first.id);
    await expect(unreadConversationIds(db, ann, [id])).resolves.toEqual([]);
    await expect(unreadConversationIds(db, bob, [id])).resolves.toEqual([id]);

    const second = await inbound(id, '<unread-2@example.org>');
    await expect(unreadConversationIds(db, ann, [id])).resolves.toEqual([id]);

    await markRead(db, ann, id, second.id);
    await markRead(db, ann, id, first.id);
    await expect(unreadConversationIds(db, ann, [id])).resolves.toEqual([]);
  });

  it('ignore what the agent wrote themselves', async () => {
    const [ann, bob] = [await agent(), await agent()];
    const { id } = await conversation('Own note');
    await addMessage(db, id, { direction: 'note', authorAgentId: ann });

    await expect(unreadConversationIds(db, ann, [id])).resolves.toEqual([]);
    await expect(unreadConversationIds(db, bob, [id])).resolves.toEqual([id]);
  });

  it('keep unread mail unread through a merge', async () => {
    const ann = await agent();
    const source = await conversation('Unread source');
    const target = await conversation('Read target');
    await inbound(source.id, '<merge-unread@example.org>');
    const seen = await inbound(target.id, '<merge-read@example.org>');
    await markRead(db, ann, target.id, seen.id);

    await mergeConversations(db, source.id, target.id);

    await expect(unreadConversationIds(db, ann, [target.id])).resolves.toEqual([target.id]);
  });

  it('stay read when both merged conversations were read', async () => {
    const ann = await agent();
    const source = await conversation('Both read source');
    const target = await conversation('Both read target');
    const one = await inbound(source.id, '<both-read-1@example.org>');
    const two = await inbound(target.id, '<both-read-2@example.org>');
    await markRead(db, ann, source.id, one.id);
    await markRead(db, ann, target.id, two.id);

    await mergeConversations(db, source.id, target.id);

    await expect(unreadConversationIds(db, ann, [target.id])).resolves.toEqual([]);
  });

  it('refuse a message from another conversation', async () => {
    const ann = await agent();
    const a = await conversation('Mine');
    const b = await conversation('Theirs');
    const other = await inbound(b.id, '<elsewhere@example.org>');
    await expect(markRead(db, ann, a.id, other.id)).rejects.toThrow('is not in conversation');
  });
});
