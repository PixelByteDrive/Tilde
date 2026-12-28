import { Rejected } from '@tilde/core';
import { type Db, getMailbox, insertMailbox, saveSyncCursor } from '@tilde/db';
import type { Storage } from '@tilde/storage';
import {
  ConnectionProblem,
  type Folder,
  type MailTransport,
  type ResendConfig,
  resendTransport,
  smtpImapTransport,
  type SmtpImapConfig,
} from '@tilde/transports';
import { openTransport, saveCredentials } from './credentials';

export interface MailboxDeps {
  db: Db;
  storage: Storage;
  secretKey: string | undefined;
}

/**
 * `fresh` files only mail arriving from now on. `import` also brings in the inbox and Sent
 * folder as closed, read conversations.
 */
export type Start = 'fresh' | 'import';

/** What mailboxes.sync_cursor holds. Null means nobody has chosen how to start yet. */
export interface SyncState {
  /** Transport cursor for the inbox. */
  inbox: string | null;
  /** Transport cursor for the Sent folder. Unset on mailboxes connected before it was read. */
  sent?: string;
  /** Start fresh: nothing received before this is ever filed. */
  since?: string;
  /** Present while history is being imported. */
  import?: { sent: string | null; end: Record<Folder, string> };
}

async function startingState(transport: MailTransport, start: Start): Promise<string> {
  const inbox = await transport.latestCursor('inbox');
  const sent = await transport.latestCursor('sent');
  const state: SyncState =
    start === 'fresh'
      ? { inbox, sent, since: new Date().toISOString() }
      : { inbox: null, import: { sent: null, end: { inbox, sent } } };
  return JSON.stringify(state);
}

/**
 * Chooses how a mailbox that has its credentials starts. The sync job does the work, and
 * resumes it if interrupted.
 */
export async function connectMailbox(
  deps: MailboxDeps,
  mailboxId: number,
  start: Start,
  open = openTransport,
) {
  const mailbox = await getMailbox(deps.db, mailboxId);
  if (!mailbox) throw new Error(`Mailbox ${mailboxId} not found`);
  const transport = await open(mailbox, deps.storage, deps.secretKey);
  const state = await startingState(transport, start);
  if (!(await saveSyncCursor(deps.db, mailboxId, mailbox.syncCursor, state))) {
    throw new Error(`Mailbox ${mailboxId} changed while connecting. Try again.`);
  }
}

export type MailboxSettings =
  { type: 'resend'; config: ResendConfig } | { type: 'smtp-imap'; config: SmtpImapConfig };

/**
 * Checks the settings against the mail servers, then saves the mailbox. Nothing is saved when
 * they do not work. The running worker picks it up within a minute.
 */
export async function addMailbox(
  { db, storage, secretKey }: MailboxDeps,
  { address, settings, start }: { address: string; settings: MailboxSettings; start: Start },
) {
  if (!secretKey) throw new Rejected('Set TILDE_SECRET_KEY on the server first');
  const transport =
    settings.type === 'resend'
      ? resendTransport(settings.config)
      : smtpImapTransport(settings.config);
  try {
    await transport.verify();
  } catch (error) {
    if (error instanceof ConnectionProblem) throw new Rejected(error.message, 400);
    throw error;
  }
  const syncCursor = await startingState(transport, start);
  return insertMailbox(db, {
    address: address.toLowerCase(),
    transportType: settings.type,
    credentialsRef: await saveCredentials(storage, secretKey, settings.config),
    syncCursor,
  });
}
