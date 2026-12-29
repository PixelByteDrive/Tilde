import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Storage } from '@tilde/storage';
import { MAX_MESSAGE_BYTES } from '@tilde/shared/files';
import { EVERYTHING } from '@tilde/shared/permissions';
import { runMacro } from './actions';
import { createAgent, createApiKey } from './auth';
import { createMacro } from './automation';
import { composeConversation } from './compose';
import { createConversation } from './conversations';
import { addUpload, takeUnusedUploads, type UploadOwner } from './files';
import { getSignature, setSignature } from './signatures';
import { listMessages } from './queries';
import { addNote, queueReply } from './replies';
import * as s from './schema';
import { createTestDb, type TestDb } from './testing';

let test: TestDb;
const stored = new Map<string, Buffer>();
const storage: Storage = {
  async put(area, data) {
    const key = `${area}/${randomUUID()}`;
    stored.set(key, data);
    return key;
  },
  get: async (key) => stored.get(key)!,
};
const outbox = { storage, secretKey: 'k'.repeat(32) };

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(() => test?.drop());

const person = async () =>
  (await createAgent(test.db, { email: `${randomUUID()}@example.com`, name: 'Ann' })).id;
async function ticket() {
  const { mailboxId, customerId } = await test.seed();
  const { id } = await createConversation(test.db, { subject: 'Order', mailboxId, customerId });
  return id;
}
const upload = (owner: UploadOwner, filename = 'a.txt', size = 3) =>
  addUpload(test.db, owner, {
    filename,
    contentType: 'text/plain',
    size,
    storageKey: `attachments/${randomUUID()}`,
  });
const outboxOf = (message: { rawMimeRef: string | null }) =>
  JSON.parse(stored.get(message.rawMimeRef!)!.toString());
const uploadsLeft = (ids: number[]) =>
  test.db
    .select()
    .from(s.uploads)
    .then((rows) => rows.filter((row) => ids.includes(row.id)).length);

describe('files on outgoing messages', () => {
  it('go with a reply in the order given, by reference, and are listed on it', async () => {
    const [agentId, conversationId] = [await person(), await ticket()];
    const owner = { agentId };
    const [one, two] = [await upload(owner, 'one.txt'), await upload(owner, 'two.txt')];
    const request = {
      conversationId,
      agentId,
      text: 'Here',
      requestId: 'r',
      uploads: { owner, ids: [two.id, one.id] },
    };
    const message = await queueReply(test.db, outbox, request);

    const { attachments } = outboxOf(message);
    expect(attachments).toMatchObject([
      { filename: 'two.txt', contentType: 'text/plain', size: 3 },
      { filename: 'one.txt' },
    ]);
    expect(attachments[0].storageKey).toMatch(/^attachments\//);
    const { items } = await listMessages(test.db, conversationId, { limit: 10 });
    expect(items[0]!.attachments.map((a) => a.filename)).toEqual(['two.txt', 'one.txt']);

    // A repeated request finds the first message, although its files are taken.
    expect((await queueReply(test.db, outbox, request)).id).toBe(message.id);
    // Another message cannot have them.
    await expect(
      queueReply(test.db, outbox, { ...request, requestId: 'other' }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('can be used only by whoever uploaded them', async () => {
    const [ann, bob, conversationId] = [await person(), await person(), await ticket()];
    const key = await createApiKey(test.db, { name: 'shop', agentId: null });
    const other = await createApiKey(test.db, { name: 'crm', agentId: null });
    const annFile = await upload({ agentId: ann });
    const keyFile = await upload({ apiKeyId: key.id });
    const note = (owner: UploadOwner, id: number) =>
      addNote(test.db, {
        conversationId,
        agentId: null,
        text: 'x',
        uploads: { owner, ids: [id] },
      });
    await expect(note({ agentId: bob }, annFile.id)).rejects.toMatchObject({ status: 404 });
    await expect(note({ apiKeyId: other.id }, keyFile.id)).rejects.toMatchObject({ status: 404 });
    await expect(note({ apiKeyId: ann }, annFile.id)).rejects.toMatchObject({ status: 404 });
    expect(await uploadsLeft([annFile.id, keyFile.id])).toBe(2);
    await note({ apiKeyId: key.id }, keyFile.id);
    await note({ agentId: ann }, annFile.id);
    expect(await uploadsLeft([annFile.id, keyFile.id])).toBe(0);
  });

  it('are refused when together they are too large to email, and then stay usable', async () => {
    const [agentId, conversationId] = [await person(), await ticket()];
    const owner = { agentId };
    const half = MAX_MESSAGE_BYTES / 2;
    const ids = [
      (await upload(owner, 'a', half)).id,
      (await upload(owner, 'b', half)).id,
      (await upload(owner, 'c', 1)).id,
    ];
    const reply = { conversationId, agentId, text: 'Big' };
    await expect(
      queueReply(test.db, outbox, { ...reply, uploads: { owner, ids } }),
    ).rejects.toMatchObject({ status: 413 });
    await queueReply(test.db, outbox, { ...reply, uploads: { owner, ids: ids.slice(0, 2) } });
  });

  it('can be ones an earlier message already has, without uploading them again', async () => {
    const [agentId, conversationId] = [await person(), await ticket()];
    const owner = { agentId };
    const first = await addNote(test.db, {
      conversationId,
      agentId,
      text: 'x',
      uploads: { owner, ids: [(await upload(owner)).id] },
    });
    const [file] = await test.db
      .select()
      .from(s.attachments)
      .where(eq(s.attachments.messageId, first.id));
    const { filename, contentType, size, storageKey } = file!;
    const message = await queueReply(test.db, outbox, {
      conversationId,
      agentId,
      text: 'Forwarded',
      files: [{ filename, contentType, size, storageKey }],
    });
    expect(outboxOf(message).attachments).toMatchObject([{ storageKey }]);
    const { items } = await listMessages(test.db, conversationId, { limit: 10 });
    expect(items.map((m) => m.attachments.length)).toEqual([1, 1]);
  });

  it('start a new ticket with it', async () => {
    const agentId = await person();
    const { mailboxId } = await test.seed();
    const owner = { agentId };
    const id = await composeConversation(test.db, outbox, {
      agentId,
      to: ['grace@example.org'],
      subject: 'Invoice',
      text: 'Attached',
      mailboxId,
      uploads: { owner, ids: [(await upload(owner, 'invoice.pdf')).id] },
    });
    const { items } = await listMessages(test.db, id, { limit: 10 });
    expect(items[0]!.attachments).toMatchObject([{ filename: 'invoice.pdf' }]);
  });

  it('are let go of when unused for a day, unless a message has the same file', async () => {
    const [agentId, conversationId] = [await person(), await ticket()];
    const owner = { agentId };
    const [old, fresh, shared] = [await upload(owner), await upload(owner), await upload(owner)];
    const yesterday = new Date(Date.now() - 25 * 3_600_000);
    const row = async (id: number) =>
      (await test.db.select().from(s.uploads).where(eq(s.uploads.id, id)))[0]!;
    for (const { id } of [old, shared]) {
      await test.db.update(s.uploads).set({ lastUsedAt: yesterday }).where(eq(s.uploads.id, id));
    }
    const { storageKey: sharedKey } = await row(shared.id);
    const { storageKey: oldKey } = await row(old.id);
    await queueReply(test.db, outbox, {
      conversationId,
      agentId,
      text: 'Same file',
      files: [{ filename: 'a', contentType: 'text/plain', size: 3, storageKey: sharedKey }],
    });
    const removed: string[] = [];
    await takeUnusedUploads(test.db, async (key) => void removed.push(key));
    expect(removed).toContain(oldKey);
    expect(removed).not.toContain(sharedKey);
    expect(await uploadsLeft([old.id, shared.id, fresh.id])).toBe(1);
  });
});

describe('signatures', () => {
  const html = '<p>Ann, <a href="https://example.com">Example</a></p>';

  it('are cleaned when saved, and nothing but formatting is none', async () => {
    const agentId = await person();
    expect(await getSignature(test.db, agentId)).toBeNull();
    await setSignature(test.db, agentId, `${html}<script>x()</script><img src="https://t.co/p">`);
    expect(await getSignature(test.db, agentId)).toMatch(
      /^<p>Ann, <a href="https:\/\/example.com"/,
    );
    expect(await getSignature(test.db, agentId)).not.toMatch(/script|t\.co/);
    await setSignature(test.db, agentId, '<p> </p><p></p>');
    expect(await getSignature(test.db, agentId)).toBeNull();
  });

  it('go under replies and new messages in both versions, and stay as they were', async () => {
    const [agentId, conversationId] = [await person(), await ticket()];
    await setSignature(test.db, agentId, html);
    const reply = { conversationId, agentId, text: 'Hi', html: '<p>Hi</p>' };
    const message = await queueReply(test.db, outbox, reply);
    await setSignature(test.db, agentId, '<p>Someone else</p>');

    const sent = outboxOf(message);
    expect(sent.text).toBe('Hi\n\n-- \nAnn, Example (https://example.com)');
    expect(sent.html).toMatch(/^<p>Hi<\/p>.*<p>Ann, <a /);
    const { items } = await listMessages(test.db, conversationId, { limit: 10 });
    expect(items[0]).toMatchObject({ bodyText: sent.text, bodyHtml: sent.html });

    const { mailboxId } = await test.seed();
    const mail = { agentId, to: ['g@example.org'], subject: 'New', text: 'Hello', mailboxId };
    const id = await composeConversation(test.db, outbox, mail);
    const [first] = (await listMessages(test.db, id, { limit: 1 })).items;
    // Without formatting there is only the plain version to sign.
    expect(first).toMatchObject({ bodyText: 'Hello\n\n-- \nSomeone else', bodyHtml: null });
  });

  it('can be left out, and never go on notes, rules or automatic mail', async () => {
    const [agentId, conversationId] = [await person(), await ticket()];
    await setSignature(test.db, agentId, html);
    const base = { conversationId, agentId, text: 'Hi', html: '<p>Hi</p>' };
    const plain = await Promise.all([
      queueReply(test.db, outbox, { ...base, signature: false }),
      queueReply(test.db, outbox, { ...base, automatic: true }),
      queueReply(test.db, outbox, { ...base, agentId: null }),
      addNote(test.db, base),
    ]);
    for (const message of plain) {
      expect(message).toMatchObject({ bodyText: 'Hi', bodyHtmlSanitized: '<p>Hi</p>' });
    }
  });

  it('go under a macro someone sends, like any reply of theirs', async () => {
    const [agentId, conversationId] = [await person(), await ticket()];
    await setSignature(test.db, agentId, html);
    const { id } = await createMacro(
      test.db,
      { admin: true, permissions: EVERYTHING },
      randomUUID(),
      [{ type: 'reply', text: 'Refunded' }],
    );
    await runMacro(test.db, { ...outbox, agentId, permissions: EVERYTHING }, id, conversationId);
    const { items } = await listMessages(test.db, conversationId, { limit: 10 });
    expect(items[0]!.bodyText).toMatch(/^Refunded\n\n-- \nAnn/);
  });
});
