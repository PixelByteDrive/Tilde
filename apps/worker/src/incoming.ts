import {
  conversationExists,
  type Db,
  filtersFor,
  findReferenced,
  holdMessage,
  isHeld,
  type IncomingMail,
  isStored,
  ownAddresses,
  refersToSent,
  storeIncoming,
} from '@tilde/db';
import { screen } from '@tilde/core';
import { clean } from '@tilde/shared/files';
import { deriveKey, type Storage } from '@tilde/storage';
import { accountMark, decideThread, parseEmail, verifyReplyAddress } from '@tilde/threading';
import type { InboundMessage } from '@tilde/transports';
import { createHash } from 'node:crypto';
import { strings } from '@tilde/shared/strings';
import { extractContent, validAddress } from './content';
import type { Mailbox } from '@tilde/mailboxes';

export interface IngestDeps {
  db: Db;
  storage: Storage;
  secretKey: string | undefined;
}

/** `released` is held mail an admin let in, which is filed like new mail but not filtered again. */
export type Source = 'live' | 'live-sent' | 'import-inbox' | 'import-sent' | 'released';

const UNKNOWN_SENDER = 'unknown-sender@invalid';
/** Longer ids do not fit in the database index. */
const MAX_ID_LENGTH = 900;

/** Errors that say the database or disk is unwell, not that this message is. */
function transient(error: unknown) {
  const { code } = ((error as { cause?: unknown }).cause ?? error) as { code?: unknown };
  return typeof code === 'string' && /^(E[A-Z]+$|CONNECT|08|25|28|3D|40|42|53|57|58|XX)/.test(code);
}

/**
 * Turns one email into a ticket or a reply on one. Returns null for mail already stored.
 * It throws only when trying again later could work, so the caller must not move past it.
 * A message that cannot be processed still becomes a ticket pointing at its raw MIME.
 */
export async function ingestMessage(
  deps: IngestDeps,
  mailbox: Mailbox,
  message: InboundMessage,
  source: Source = 'live',
) {
  const { db, storage } = deps;
  const secret = deriveKey(deps.secretKey, 'threading').toString('hex');
  const rawMimeRef = await storage.put('mime', message.raw);
  const hashId = `<${createHash('sha256').update(message.raw).digest('hex')}@synthesized.invalid>`;
  const importedAt = source.startsWith('import') ? message.receivedAt : null;
  const stored = { rawMimeRef, providerMessageId: message.providerMessageId };

  async function file() {
    const email = await parseEmail(message.raw);
    // Password links must never become tickets, which the whole team can read. They turn up
    // here as copies in the Sent folder, or when someone's address is the mailbox itself.
    if (email.accountMark && email.to.some((to) => accountMark(to, secret) === email.accountMark))
      return null;
    const usable = (id: string) => id.length <= MAX_ID_LENGTH && !id.includes('\0');
    const rfcMessageId =
      email.messageId && usable(email.messageId) ? clean(email.messageId, MAX_ID_LENGTH) : hashId;
    // Covers refetched mail and our own replies coming back.
    if (await isStored(db, rfcMessageId)) return null;
    if (source !== 'released' && (await isHeld(db, mailbox.id, rfcMessageId))) return null;

    const own = mailbox.address;
    const isOwn = (address: string) =>
      address === own || verifyReplyAddress(address, own, secret) !== null;
    const fromOwn = email.from !== null && isOwn(email.from);
    const recipient = [...email.to, ...email.cc].find((a) => validAddress(a) && !isOwn(a));
    // Who an answer should reach, when that is not who the mail says it is from.
    const isOurs = await ownAddresses(db);
    const replyTo = email.replyTo.find((a) => validAddress(a) && !isOurs(a));
    // A website's form writes from our address, to our address, for whoever filled it in.
    const form = fromOwn && !recipient && replyTo !== undefined;
    // In history, our own address in the inbox is a copy of something we sent. In new mail
    // the From line is no proof of that, so it is shown as incoming and nothing reacts to it.
    const outbound =
      source === 'live-sent' ||
      (!form && (source === 'import-sent' || (source === 'import-inbox' && fromOwn)));
    // Our own reply, filed in Sent by the provider, perhaps under a new Message-ID.
    const ours = email.replyTo.some((a) => verifyReplyAddress(a, own, secret) !== null);
    if (source === 'live-sent' && ours) return null;
    const writer = outbound ? email.from : (replyTo ?? email.from);
    const other = outbound ? (recipient ?? own) : writer;
    const customerEmail = validAddress(other) ? other : UNKNOWN_SENDER;

    const inReplyTo = email.inReplyTo.filter(usable).slice(-100);
    const references = email.references.filter(usable).slice(-100);

    /** What keeps this mail out, or null to let it in. */
    async function caughtBy(senders: string[]) {
      const { mode, entries } = await filtersFor(db, mailbox.id);
      const caught = screen(senders, entries, mode);
      if (!caught || mode === 'block') return caught;
      // An answer to the team gets in, though its writer is on no list.
      const answers =
        [...email.to, ...email.cc, ...email.deliveredTo].some(
          (a) => verifyReplyAddress(a, own, secret) !== null,
        ) || (await refersToSent(db, [...inReplyTo, ...references]));
      return answers ? null : caught;
    }

    // Only new mail in the inbox. History and what the team sent are not filtered.
    if (source === 'live') {
      const senders = [email.from, replyTo].filter(
        (a): a is string => !!a && validAddress(a) && !isOurs(a),
      );
      // Mail from nobody but ourselves is ours to keep.
      const caught = senders.length === 0 && fromOwn ? null : await caughtBy(senders);
      if (caught) {
        await holdMessage(db, {
          mailboxId: mailbox.id,
          rfcMessageId,
          ...stored,
          oversized: message.oversized,
          sender: clean(writer ?? UNKNOWN_SENDER, 320),
          subject: clean(email.subject, 1000),
          matched: caught.entry,
          receivedAt: message.receivedAt,
        });
        return null;
      }
    }

    const known = await findReferenced(db, [...inReplyTo, ...references]);
    const decision = decideThread(
      { ...email, inReplyTo, references },
      // No candidates: suggestions for look-alike conversations are not stored anywhere yet.
      { mailboxAddress: own, secret, now: message.receivedAt, known, candidates: [] },
    );
    let conversationId = decision.action === 'attach' ? decision.conversationId : null;
    if (conversationId !== null && !(await conversationExists(db, conversationId))) {
      conversationId = null;
    }

    const content = await extractContent(message.raw, message.oversized);
    const files: IncomingMail['attachments'] = [];
    for (const { content: data, ...info } of content.files) {
      files.push({
        ...info,
        size: data.length,
        storageKey: await storage.put('attachments', data),
      });
    }
    const people = (['from', 'to', 'cc'] as const).flatMap((role) =>
      (role === 'from' ? [writer] : email[role])
        .filter((address) => validAddress(address))
        .filter((address) => !isOwn(address!))
        .slice(0, 100)
        .map((address) => ({ address: address!, role })),
    );

    return storeIncoming(db, {
      mailboxId: mailbox.id,
      rfcMessageId,
      direction: outbound ? 'outbound' : 'inbound',
      customer: { email: customerEmail, name: content.nameOf(customerEmail) },
      conversationId,
      needsReview: decision.action === 'attach' && decision.needsReview,
      subject: content.subject,
      participants: people,
      message: { ...stored, bodyText: content.text, bodyHtmlSanitized: content.html },
      attachments: files,
      importedAt,
      // An out-of-office answer is not the customer coming back.
      reopens: !outbound && !importedAt && !fromOwn && email.automated !== 'auto-reply',
      // No rule should answer someone the team has just written to.
      event: outbound || importedAt || fromOwn ? null : { automated: email.automated },
    });
  }

  try {
    try {
      return await file();
    } catch {
      // Losing a race with another writer is settled by trying again.
      return await file();
    }
  } catch (error) {
    if (transient(error)) throw error;
    const cause = ((error as Error).cause ?? error) as Error;
    console.error(
      `Mailbox ${mailbox.id}: could not process the message kept at ${rawMimeRef}: ${cause.name}`,
    );
    return storeIncoming(db, {
      mailboxId: mailbox.id,
      rfcMessageId: hashId,
      direction: 'inbound',
      customer: { email: UNKNOWN_SENDER, name: null },
      conversationId: null,
      needsReview: true,
      subject: strings.mail.unreadableSubject,
      participants: [],
      message: {
        ...stored,
        bodyText: strings.mail.unreadableBody(rawMimeRef),
        bodyHtmlSanitized: null,
      },
      attachments: [],
      importedAt,
      reopens: false,
      event: importedAt ? null : { automated: null },
    });
  }
}
