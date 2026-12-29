import { randomUUID } from 'node:crypto';
import { Rejected } from '@tilde/core';
import { connectedMailboxes } from '@tilde/db';
import { openTransport } from '@tilde/mailboxes';
import { strings } from '@tilde/shared/strings';
import { deriveKey } from '@tilde/storage';
import { accountMark } from '@tilde/threading';
import type { Deps } from './http';

/** Account email goes out from the mailbox that was connected first. */
export async function accountMailbox({ db, secretKey }: Deps) {
  const [mailbox] = (await connectedMailboxes(db)).sort((a, b) => a.id - b.id);
  if (!mailbox || !secretKey) throw new Rejected(strings.errors.noAccountMailbox, 409);
  return mailbox;
}

export async function sendPasswordLink(
  deps: Deps,
  { email, name }: { email: string; name: string },
  token: string,
  kind: 'invite' | 'reset',
) {
  const mailbox = await accountMailbox(deps);
  const transport = await openTransport(mailbox, deps.storage, deps.secretKey, deps.db);
  const secret = deriveKey(deps.secretKey, 'threading').toString('hex');
  const words = strings.accountMail[kind];
  await transport.send({
    from: { address: mailbox.address, name: mailbox.fromName ?? undefined },
    to: [email],
    subject: words.subject,
    // In the fragment, which browsers do not send to the server or its logs.
    text: words.text(name, `${deps.publicUrl}/#reset/${token}`),
    messageId: `<${randomUUID()}@${mailbox.address.split('@').at(-1)}>`,
    autoSubmitted: true,
    headers: { 'X-Tilde-Account': accountMark(email, secret) },
  });
}
