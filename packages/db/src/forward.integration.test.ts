import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { MAX_FILE_BYTES } from '@tilde/shared/files';
import { htmlToText } from '@tilde/shared/html';
import { deriveKey } from '@tilde/storage';
import { replyAddress } from '@tilde/threading';
import { createAgent } from './auth';
import { composeConversation } from './compose';
import { addMessage, createConversation } from './conversations';
import { listDrafts, saveDraft } from './drafts';
import { takeUnusedUploads } from './files';
import { prepareForward } from './forward';
import { addNote, queueReply, type StoredOutbound } from './replies';
import * as s from './schema';
import { setSignature } from './signatures';
import { createTestDb, type TestDb } from './testing';

let test: TestDb;
let ann: number;
const kept = new Map<string, Buffer>();
const storage = {
  put: async (area: string, data: Buffer) => {
    const key = `${area}/${randomUUID()}`;
    kept.set(key, data);
    return key;
  },
  get: async (key: string) => kept.get(key)!,
};
const secretKey = 'k'.repeat(32);
const outbox = { storage, secretKey };

beforeAll(async () => {
  test = await createTestDb();
  ann = (await createAgent(test.db, { email: 'ann@example.com', name: 'Ann' })).id;
});
afterAll(() => test?.drop());

const file = (filename: string, size = 3) => ({
  filename,
  size,
  contentType: 'text/plain',
  storageKey: `attachments/${randomUUID()}`,
});

/** A customer's mail with a file, our answer with a Bcc, a note, and an answer that failed. */
async function ticket() {
  const { mailboxId, customerId } = await test.seed();
  // Short enough that its signed addresses fit.
  const [mailbox] = await test.db
    .update(s.mailboxes)
    .set({ address: `help-${randomUUID().slice(0, 8)}@example.com` })
    .where(eq(s.mailboxes.id, mailboxId))
    .returning();
  await test.db.update(s.customers).set({ name: 'Ada' }).where(eq(s.customers.id, customerId));
  const { id } = await createConversation(test.db, { subject: 'Kiln', mailboxId, customerId });
  const token = replyAddress(
    mailbox!.address,
    id,
    deriveKey(secretKey, 'threading').toString('hex'),
  );
  const raw = `From: Ada <ada@example.org>\r\nTo: ${token}\r\nCc: Bo <bo@example.org>\r\nBcc: secret@example.org\r\nSubject: Kiln\r\n\r\nX-Body: To: body@example.org`;
  const first = await addMessage(test.db, id, {
    direction: 'inbound',
    authorCustomerId: customerId,
    bodyText: 'It is hot',
    bodyHtmlSanitized: `<h2>It is <b>hot</b></h2><table><tr><td>Item</td><td>40</td></tr></table><p>${token}</p>`,
    rawMimeRef: await storage.put('mime', Buffer.from(raw)),
    createdAt: new Date('2026-12-28T09:05:00Z'),
  });
  const photo = file('photo.png');
  await test.db.insert(s.attachments).values({ ...photo, messageId: first.id });
  const reply = await queueReply(test.db, outbox, {
    conversationId: id,
    agentId: ann,
    text: 'Let it <cool>',
    bcc: ['hidden@example.org'],
    files: [file('manual.pdf')],
  });
  const note = await addNote(test.db, {
    conversationId: id,
    agentId: ann,
    text: 'He is difficult',
    files: [file('invoice.pdf')],
  });
  const failed = await queueReply(test.db, outbox, {
    conversationId: id,
    agentId: ann,
    text: 'Never arrived',
  });
  await test.db
    .update(s.messages)
    .set({ sentStatus: 'failed' })
    .where(eq(s.messages.id, failed.id));
  return { id, mailboxId, address: mailbox!.address, first, reply, note, photo, token };
}
const forward = (conversationId: number, messageId?: number) =>
  prepareForward(test.db, outbox, {
    conversationId,
    messageId,
    owner: { agentId: ann },
    timeZone: 'Europe/Paris',
  });

it('writes out one message under the usual lines, readable as plain text', async () => {
  const { id, first, address, mailboxId, photo, token } = await ticket();
  const made = await forward(id, first.id);
  expect(made).toMatchObject({ subject: 'Fwd: Kiln', mailboxId, leftOut: [] });
  expect(made.files).toEqual([{ id: made.files[0]!.id, filename: 'photo.png', size: 3 }]);
  const customer = (await test.db.select().from(s.customers)).at(-1)!.primaryEmail;
  expect(htmlToText(made.html).split('\n').filter(Boolean)).toEqual([
    '---------- Forwarded message ----------',
    `From: Ada <${customer}>`,
    'Date: Mon, 28 Dec 2026 at 10:05 GMT+1',
    'Subject: Kiln',
    `To: ${address}`,
    'Cc: bo@example.org',
    'It is hot',
    'Item | 40',
    address,
  ]);
  // It would let whoever gets this write into the customer's ticket.
  expect(token).toMatch(/\+t-\d+-/);
  expect(made.html).not.toContain('+t-');
  const [upload] = await test.db
    .select()
    .from(s.uploads)
    .where(eq(s.uploads.id, made.files[0]!.id));
  expect(upload).toMatchObject({ agentId: ann, storageKey: photo.storageKey });
});

it('writes out a conversation without notes, Bcc or what never arrived', async () => {
  const { id, address, note } = await ticket();
  const made = await forward(id);
  const text = htmlToText(made.html);
  expect(text.indexOf('It is hot')).toBeLessThan(text.indexOf('Let it <cool>'));
  expect(text).toContain(`From: ${address}`);
  expect(text).not.toMatch(/difficult|hidden@|secret@|Never arrived|ann@example/);
  expect(made.files.map((f) => f.filename)).toEqual(['photo.png', 'manual.pdf']);
  await expect(forward(id, note.id)).rejects.toThrow('Internal notes stay');
  const other = await ticket();
  await expect(forward(other.id, note.id)).rejects.toThrow('not in conversation');
});

it('says which files do not fit, and shortens what is too long', async () => {
  const { id, first } = await ticket();
  await test.db
    .insert(s.attachments)
    .values({ ...file('huge.zip', MAX_FILE_BYTES - 1), messageId: first.id });
  const made = await forward(id, first.id);
  expect(made.files.map((f) => f.filename)).toEqual(['photo.png']);
  expect(made.leftOut).toEqual(['huge.zip']);

  await test.db
    .update(s.messages)
    .set({ bodyText: 'long '.repeat(100_000), bodyHtmlSanitized: '<p>long</p>'.repeat(50_000) })
    .where(eq(s.messages.id, first.id));
  expect((await forward(id, first.id)).html.length).toBeLessThan(160_000);
  const whole = await forward(id);
  // The latest are kept.
  expect(whole.html).toContain('Let it');
  expect(whole.html.length).toBeLessThan(160_000);
  expect(whole.html).toMatch(/shortened|left out/);
});

it('sends it as a ticket of its own, and notes that on the original', async () => {
  const { id, mailboxId, photo } = await ticket();
  await setSignature(test.db, ann, '<p>Ann, Kilns</p>');
  const made = await forward(id);
  // Kept as a draft in between, which remembers where it came from.
  const draftId = randomUUID();
  const { draft } = await saveDraft(
    test.db,
    ann,
    { id: draftId },
    {
      html: `<p>Can you help?</p>${made.html}`,
      recipients: null,
      subject: made.subject,
      mailboxId,
      leaveOutSignature: false,
      uploadIds: made.files.map((f) => f.id),
      forwardOf: id,
    },
    { base: null },
  );
  expect(draft).toMatchObject({ forwardOf: id, files: [{}, {}] });
  expect((await listDrafts(test.db, ann, null))[0]).toMatchObject({ forwardOf: id });

  const html = draft!.html;
  const send = () =>
    composeConversation(test.db, outbox, {
      agentId: ann,
      to: ['kilnworks@example.net'],
      cc: ['bo@example.net'],
      bcc: ['quiet@example.net'],
      subject: made.subject,
      text: htmlToText(html),
      html,
      mailboxId,
      uploads: { owner: { agentId: ann }, ids: made.files.map((f) => f.id) },
      draftVersion: draft!.version,
      requestId: 'once',
      forward: { of: id, linkTo: (ticket) => `https://help.example.org/#${ticket}` },
    });
  const created = await send();
  expect(created).not.toBe(id);
  expect(await send()).toBe(created);

  const [sent] = await test.db
    .select()
    .from(s.messages)
    .where(eq(s.messages.conversationId, created));
  const stored = JSON.parse(kept.get(sent!.rawMimeRef!)!.toString()) as StoredOutbound;
  expect(stored).toMatchObject({ to: ['kilnworks@example.net'], subject: 'Fwd: Kiln' });
  // The signature goes under what Ann wrote, not under what she sends on.
  expect(stored.text).toMatch(/Can you help\?\s+-- \nAnn, Kilns\s+-+ Forwarded message/);
  expect(stored.html).toMatch(/Can you help\?.*Ann, Kilns.*Forwarded message/s);
  expect(stored.attachments!.map((a) => a.storageKey)).toContain(photo.storageKey);

  const notes = await test.db
    .select()
    .from(s.messages)
    .where(and(eq(s.messages.conversationId, id), eq(s.messages.direction, 'note')));
  expect(notes).toHaveLength(2);
  const note = notes.at(-1)!;
  expect(note.authorAgentId).toBe(ann);
  expect(note.bodyText).toBe(
    `Forwarded to kilnworks@example.net and bo@example.net, and 1 more on Bcc, as a ticket of its own (https://help.example.org/#${created}).`,
  );
  expect(note.bodyHtmlSanitized).toContain(`href="https://help.example.org/#${created}"`);
});

it('never removes a file that is still on the message it came from', async () => {
  const { id, first } = await ticket();
  await forward(id, first.id);
  const remove = vi.fn(async () => {});
  await takeUnusedUploads(test.db, remove, new Date(Date.now() + 25 * 3_600_000));
  expect(remove).not.toHaveBeenCalled();
  expect(await test.db.select().from(s.uploads)).toEqual([]);
});
