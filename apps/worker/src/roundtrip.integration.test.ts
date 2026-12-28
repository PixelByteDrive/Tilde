import { agents, changeStatus, getConversation, mailboxes, queueReply } from '@tilde/db';
import { diskStorage } from '@tilde/storage';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import nodemailer, { type SendMailOptions } from 'nodemailer';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../packages/db/src/testing';
import { connectMailbox, openTransport, saveCredentials } from '@tilde/mailboxes';
import { syncMailbox } from './ingest';
import { deliver } from './send';

const secretKey = 'k'.repeat(32);
const address = `${randomUUID()}@example.com`;
let test: TestDb;
let root: string;

beforeAll(async () => {
  test = await createTestDb();
  root = await mkdtemp(join(tmpdir(), 'tilde-roundtrip-'));
});
afterAll(async () => {
  await test?.drop();
  await rm(root, { recursive: true, force: true });
});

async function customerSends(options: SendMailOptions) {
  const smtp = nodemailer.createTransport({ host: '127.0.0.1', port: 3025, ignoreTLS: true });
  await smtp.sendMail({ from: 'ada@example.org', to: address, ...options });
  smtp.close();
}

it('email becomes a ticket, is answered, and the answer comes back to it', async () => {
  const { db } = test;
  const storage = diskStorage(root);
  const deps = { db, storage, secretKey };
  const local = { host: '127.0.0.1', security: 'none' as const };
  const credentialsRef = await saveCredentials(storage, secretKey, {
    imap: { ...local, port: 3143, auth: { user: address, password: 'x' } },
    smtp: { ...local, port: 1026 },
  });
  const [mailbox] = await db
    .insert(mailboxes)
    .values({ address, transportType: 'smtp-imap', credentialsRef })
    .returning();
  const [agent] = await db
    .insert(agents)
    .values({ email: 'ann@example.com', name: 'Ann' })
    .returning();

  await connectMailbox(deps, mailbox!.id, 'fresh');
  const transport = await openTransport(mailbox!, storage, secretKey);
  await customerSends({ subject: 'Printer', text: 'It is on fire' });
  await syncMailbox(deps, mailbox!.id, transport);

  const [ticket] = await db.query.conversations.findMany();
  const reply = await queueReply(
    db,
    { storage, secretKey },
    { conversationId: ticket!.id, agentId: agent!.id, text: 'Unplug it' },
  );
  await deliver({ ...deps, connection: {} }, reply.id);
  await changeStatus(db, ticket!.id, { type: 'close' });

  // Answer with nothing but the signed reply address to go on.
  const sent = JSON.parse((await storage.get(reply.rawMimeRef!)).toString());
  // The test server has no plus-addressing, so deliver to the mailbox as a provider would.
  await customerSends({
    to: sent.replyTo,
    envelope: { from: 'ada@example.org', to: address },
    subject: 'thanks',
    text: 'Fire is out',
  });
  await syncMailbox(deps, mailbox!.id, transport);

  const after = await getConversation(db, ticket!.id);
  expect(after!.status).toBe('open');
  expect(after!.messages.map((m) => [m.direction, m.sentStatus])).toEqual([
    ['inbound', null],
    ['outbound', 'sent'],
    ['inbound', null],
  ]);
});
