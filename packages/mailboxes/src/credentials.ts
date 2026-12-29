import { type Db, type mailboxes, setCredentials } from '@tilde/db';
import { decrypt, encrypt, type Storage } from '@tilde/storage';
import {
  gmailTransport,
  type GmailConfig,
  mailgunTransport,
  type MailgunConfig,
  type MailTransport,
  microsoftTransport,
  type MicrosoftConfig,
  postmarkTransport,
  type PostmarkConfig,
  resendTransport,
  type ResendConfig,
  sesTransport,
  type SesConfig,
  smtpImapTransport,
  type SmtpImapConfig,
} from '@tilde/transports';
import { strings } from '@tilde/shared/strings';

export type Mailbox = typeof mailboxes.$inferSelect;

/** What each kind of mailbox keeps, encrypted. */
export interface Configs {
  'smtp-imap': SmtpImapConfig;
  resend: ResendConfig;
  postmark: PostmarkConfig;
  mailgun: MailgunConfig;
  ses: SesConfig;
  microsoft: MicrosoftConfig;
  gmail: GmailConfig;
}
export type TransportType = keyof Configs;
export type MailboxSettings = {
  [T in TransportType]: { type: T; config: Configs[T] };
}[TransportType];

/** Signed-in accounts hand out new refresh tokens far more often than one needs keeping. */
const KEEP_TOKEN_EVERY_MS = 24 * 60 * 60_000;

/** Returns the credentialsRef to put on the mailbox row. */
export function saveCredentials(storage: Storage, secretKey: string, config: object) {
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

/**
 * The transport for settings that may not be saved yet. `spoolName` is where the webhook of a
 * Postmark mailbox leaves its mail.
 */
export function transportFor(
  { type, config }: MailboxSettings,
  storage: Storage,
  spoolName: string,
  onRefreshToken?: (token: string) => Promise<void>,
): MailTransport {
  switch (type) {
    case 'smtp-imap':
      return smtpImapTransport(config);
    case 'resend':
      return resendTransport(config);
    case 'postmark':
      if (!storage.spool) throw new Error(strings.errors.unknownTransport);
      return postmarkTransport(config, storage.spool(spoolName));
    case 'mailgun':
      return mailgunTransport(config);
    case 'ses':
      return sesTransport(config);
    case 'microsoft':
      return microsoftTransport(config, onRefreshToken);
    case 'gmail':
      return gmailTransport(config, onRefreshToken);
    default:
      throw new Error(strings.errors.unknownTransport);
  }
}

export const spoolOf = (mailboxId: number) => `mailbox-${mailboxId}`;

/** With a database, a signed-in mailbox keeps its sign-in from running out. */
export async function openTransport(
  mailbox: Mailbox,
  storage: Storage,
  secretKey: string | undefined,
  db?: Db,
): Promise<MailTransport> {
  const { id, transportType } = mailbox;
  const config = (await openCredentials(mailbox, storage, secretKey)) as { tokenSavedAt?: number };
  let ref = mailbox.credentialsRef!;

  const keepToken = async (refreshToken: string) => {
    if (!db || Date.now() - (config.tokenSavedAt ?? 0) < KEEP_TOKEN_EVERY_MS) return;
    config.tokenSavedAt = Date.now();
    const next = await saveCredentials(storage, secretKey!, { ...config, refreshToken });
    // Not over a mailbox that was connected again meanwhile.
    if (await setCredentials(db, id, next, ref)) ref = next;
  };

  const settings = { type: transportType, config } as MailboxSettings;
  return transportFor(settings, storage, spoolOf(id), keepToken);
}
