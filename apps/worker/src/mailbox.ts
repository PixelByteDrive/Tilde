import type { mailboxes } from '@tilde/db';
import { decrypt, encrypt, type Storage } from '@tilde/storage';
import { type MailTransport, smtpImapTransport, type SmtpImapConfig } from '@tilde/transports';

export type Mailbox = typeof mailboxes.$inferSelect;

/** Returns the credentialsRef to put on the mailbox row. */
export function saveCredentials(storage: Storage, secretKey: string, config: SmtpImapConfig) {
  return storage.put('secrets', encrypt(Buffer.from(JSON.stringify(config)), secretKey));
}

export async function openTransport(
  mailbox: Mailbox,
  storage: Storage,
  secretKey: string | undefined,
): Promise<MailTransport> {
  if (mailbox.transportType !== 'smtp-imap' || !mailbox.credentialsRef) {
    throw new Error(`Mailbox ${mailbox.id} is not set up`);
  }
  const sealed = await storage.get(mailbox.credentialsRef);
  return smtpImapTransport(JSON.parse(decrypt(sealed, secretKey).toString()) as SmtpImapConfig);
}
