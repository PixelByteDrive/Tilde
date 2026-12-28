import type { mailboxes } from '@tilde/db';
import { decrypt, encrypt, type Storage } from '@tilde/storage';
import {
  type MailTransport,
  type ResendConfig,
  resendTransport,
  smtpImapTransport,
  type SmtpImapConfig,
} from '@tilde/transports';
import { strings } from '@tilde/shared/strings';

export type Mailbox = typeof mailboxes.$inferSelect;

/** Returns the credentialsRef to put on the mailbox row. */
export function saveCredentials(
  storage: Storage,
  secretKey: string,
  config: SmtpImapConfig | ResendConfig,
) {
  return storage.put('secrets', encrypt(Buffer.from(JSON.stringify(config)), secretKey));
}

export async function openCredentials(
  { id, credentialsRef }: Mailbox,
  storage: Storage,
  secretKey: string | undefined,
): Promise<unknown> {
  if (!credentialsRef) throw new Error(strings.errors.mailboxNotSetUp(id));
  return JSON.parse(decrypt(await storage.get(credentialsRef), secretKey).toString());
}

export async function openTransport(
  mailbox: Mailbox,
  storage: Storage,
  secretKey: string | undefined,
): Promise<MailTransport> {
  const { id, transportType } = mailbox;
  if (!['smtp-imap', 'resend'].includes(transportType)) {
    throw new Error(strings.errors.mailboxNotSetUp(id));
  }
  const config = await openCredentials(mailbox, storage, secretKey);
  return transportType === 'resend'
    ? resendTransport(config as ResendConfig)
    : smtpImapTransport(config as SmtpImapConfig);
}
