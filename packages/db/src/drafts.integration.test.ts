import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Storage } from '@tilde/storage';
import { createAgent } from './auth';
import { createConversation, mergeConversations } from './conversations';
import { discardDraft, type DraftContent, listDrafts, saveDraft } from './drafts';
import { addUpload } from './files';
import { addNote, queueReply } from './replies';
import * as s from './schema';
import { createTestDb, type TestDb } from './testing';

let test: TestDb;
const storage: Storage = {
  put: async (area) => `${area}/${randomUUID()}`,
  get: async () => Buffer.from(''),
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
const content = (html: string, more: Partial<DraftContent> = {}): DraftContent => ({
  html,
  recipients: null,
  subject: '',
  mailboxId: null,
  leaveOutSignature: false,
  uploadIds: [],
  ...more,
});
/** Saves on top of `base`, and expects that to be fine. */
async function save(
  agentId: number,
  place: Parameters<typeof saveDraft>[2],
  html: string,
  base: string | null = null,
  more: Partial<DraftContent> = {},
) {
  const { stale, draft } = await saveDraft(test.db, agentId, place, content(html, more), { base });
  expect(stale).toBe(false);
  return draft!;
}
const upload = (agentId: number, size = 3) =>
  addUpload(
    test.db,
    { agentId },
    { filename: 'a.txt', contentType: 'text/plain', size, storageKey: `attachments/${size}` },
  );

it('keeps one draft per person, ticket and kind, with everything in it', async () => {
  const [ann, bob, conversationId] = [await person(), await person(), await ticket()];
  const recipients = {
    to: ['a@example.org'],
    cc: [],
    bcc: ['eve@example.org'],
    typed: { to: '', cc: 'half@', bcc: '' },
  };
  const file = await upload(ann);
  await save(ann, { conversationId, kind: 'reply' }, '<p>Reply</p><script>x()</script>', null, {
    recipients,
    leaveOutSignature: true,
    uploadIds: [file.id],
  });
  await save(ann, { conversationId, kind: 'note' }, '<p>Note</p>');
  await save(bob, { conversationId, kind: 'reply' }, '<p>Of Bob</p>');

  const mine = await listDrafts(test.db, ann, conversationId);
  expect(mine).toHaveLength(2);
  expect(mine.find((d) => d.kind === 'reply')).toMatchObject({
    html: '<p>Reply</p>',
    recipients,
    leaveOutSignature: true,
    files: [{ id: file.id, filename: 'a.txt', size: 3 }],
  });
  expect(await listDrafts(test.db, bob, conversationId)).toMatchObject([{ html: '<p>Of Bob</p>' }]);
  expect(await listDrafts(test.db, ann, null)).toEqual([]);
});

it('keeps several drafts of new messages, the latest first', async () => {
  const [agentId, { mailboxId }] = [await person(), await test.seed()];
  const [one, two] = [randomUUID(), randomUUID()];
  const first = await save(agentId, { id: one }, '<p>1</p>', null, { subject: 'One', mailboxId });
  await save(agentId, { id: two }, '<p>2</p>');
  await save(agentId, { id: one }, '<p>1, more</p>', first.version, { subject: 'One', mailboxId });
  expect(await listDrafts(test.db, agentId, null)).toMatchObject([
    {
      id: one,
      kind: 'new',
      conversationId: null,
      html: '<p>1, more</p>',
      subject: 'One',
      mailboxId,
    },
    { id: two },
  ]);
});

it('refuses a save that did not start from the latest one, and says what that is', async () => {
  const [agentId, conversationId] = [await person(), await ticket()];
  const place = { conversationId, kind: 'reply' } as const;
  const first = await save(agentId, place, '<p>1</p>');
  const second = await save(agentId, place, '<p>2</p>', first.version);

  for (const base of [first.version, null, randomUUID()]) {
    const late = await saveDraft(test.db, agentId, place, content('<p>old</p>'), { base });
    expect(late).toMatchObject({ stale: true, draft: { html: '<p>2</p>' } });
  }
  expect(await discardDraft(test.db, agentId, second.id, first.version)).toMatchObject({
    stale: true,
    draft: { version: second.version },
  });
  expect(await discardDraft(test.db, agentId, second.id, second.version)).toEqual({ stale: false });
  // Gone already is as good as discarded.
  expect(await discardDraft(test.db, agentId, second.id, second.version)).toEqual({ stale: false });
  // A tab that still has it open does not bring it back by itself.
  const late = await saveDraft(test.db, agentId, place, content('<p>3</p>'), {
    base: second.version,
  });
  expect(late).toEqual({ stale: true, draft: null });
});

it('lets only one of two saves at once through', async () => {
  const [agentId, conversationId] = [await person(), await ticket()];
  const place = { conversationId, kind: 'note' } as const;
  const results = await Promise.all(
    ['<p>a</p>', '<p>b</p>'].map((html) =>
      saveDraft(test.db, agentId, place, content(html), { base: null }),
    ),
  );
  expect(results.filter((r) => r.stale)).toHaveLength(1);
});

it("is nobody else's to change, discard or send", async () => {
  const [ann, bob, conversationId] = [await person(), await person(), await ticket()];
  const id = randomUUID();
  const draft = await save(ann, { id }, '<p>Mine</p>');
  await expect(
    saveDraft(test.db, bob, { id }, content('<p>Not mine</p>'), { base: draft.version }),
  ).resolves.toEqual({ stale: true, draft: null });
  await expect(
    saveDraft(test.db, bob, { id }, content('<p>Not mine</p>'), { base: null }),
  ).rejects.toThrow();
  await discardDraft(test.db, bob, id, draft.version);
  await expect(
    queueReply(test.db, outbox, {
      conversationId,
      agentId: bob,
      text: 'x',
      draftVersion: draft.version,
    }),
  ).rejects.toMatchObject({ status: 409 });
  expect(await listDrafts(test.db, ann, null)).toMatchObject([{ html: '<p>Mine</p>' }]);
});

it('goes when it is sent, once, and only in the version that was sent', async () => {
  const [agentId, conversationId] = [await person(), await ticket()];
  const place = { conversationId, kind: 'reply' } as const;
  const [kept, dropped] = [await upload(agentId), await upload(agentId)];
  const uploadIds = [kept.id, dropped.id];
  const first = await save(agentId, place, '<p>1</p>', null, { uploadIds });
  const second = await save(agentId, place, '<p>2</p>', first.version, { uploadIds });
  const reply = {
    conversationId,
    agentId,
    text: '2',
    uploads: { owner: { agentId }, ids: [kept.id] },
  };
  await expect(
    queueReply(test.db, outbox, { ...reply, draftVersion: first.version }),
  ).rejects.toMatchObject({ status: 409 });
  const request = { ...reply, draftVersion: second.version, requestId: 'one' };
  const sent = await queueReply(test.db, outbox, request);
  expect(await listDrafts(test.db, agentId, conversationId)).toEqual([]);
  // The same request again is not an error. The same draft from another tab is.
  expect((await queueReply(test.db, outbox, request)).id).toBe(sent.id);
  await expect(queueReply(test.db, outbox, { ...request, requestId: 'two' })).rejects.toMatchObject(
    { status: 409 },
  );
  // The file that was not sent is let go of.
  const [left] = await test.db.select().from(s.uploads).where(eq(s.uploads.id, dropped.id));
  expect(left!.draftId).toBeNull();

  const note = await save(agentId, { conversationId, kind: 'note' }, '<p>n</p>');
  await addNote(test.db, { conversationId, agentId, text: 'n', draftVersion: note.version });
  expect(await listDrafts(test.db, agentId, conversationId)).toEqual([]);
});

it("cannot take someone else's files, or more than fit", async () => {
  const [ann, bob, conversationId] = [await person(), await person(), await ticket()];
  const place = { conversationId, kind: 'reply' } as const;
  const file = await upload(ann);
  await expect(
    saveDraft(test.db, bob, place, content('x', { uploadIds: [file.id] }), { base: null }),
  ).rejects.toMatchObject({ status: 404 });
  const large = await Promise.all([1, 2].map(() => upload(ann, 20 * 1024 * 1024)));
  await expect(
    saveDraft(test.db, ann, place, content('x', { uploadIds: large.map((f) => f.id) }), {
      base: null,
    }),
  ).rejects.toMatchObject({ status: 413 });
});

it('follows a ticket that is merged, and joins the one already there', async () => {
  const [ann, bob] = [await person(), await person()];
  const [source, target] = [await ticket(), await ticket()];
  const file = await upload(ann);
  const old = await save(ann, { conversationId: source, kind: 'reply' }, '<p>source</p>', null, {
    uploadIds: [file.id],
  });
  const there = await save(ann, { conversationId: target, kind: 'reply' }, '<p>target</p>');
  const moved = await save(bob, { conversationId: source, kind: 'note' }, '<p>bob</p>');
  await mergeConversations(test.db, source, target);

  // Found from the old ticket too, which people may still have open.
  for (const id of [source, target]) {
    expect(await listDrafts(test.db, ann, id)).toMatchObject([
      { id: there.id, conversationId: target, files: [{ id: file.id }] },
    ]);
  }
  const [joined] = await listDrafts(test.db, ann, target);
  expect(joined!.html).toBe('<p>target</p><p>source</p>');
  // Both tabs that had one open are behind now.
  expect([old.version, there.version]).not.toContain(joined!.version);
  // One that only moved can still be written in from the old ticket.
  await save(bob, { conversationId: source, kind: 'note' }, '<p>bob, more</p>', moved.version);
  expect(await listDrafts(test.db, bob, target)).toMatchObject([{ html: '<p>bob, more</p>' }]);
});
