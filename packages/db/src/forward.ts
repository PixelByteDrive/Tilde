import { Rejected } from '@tilde/core';
import type { Forward } from '@tilde/shared';
import { MAX_FILES, MAX_MESSAGE_BYTES } from '@tilde/shared/files';
import { sanitizeHtml } from '@tilde/shared/html';
import { strings } from '@tilde/shared/strings';
import type { Storage } from '@tilde/storage';
import { isReplyAddress, parseEmail } from '@tilde/threading';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Executor, Tx } from './client';
import { addUpload, type StoredFile, type UploadOwner } from './files';
import { addNote, type StoredOutbound } from './replies';
import { attachments, conversations, customers, mailboxes, messages } from './schema';

const words = strings.forward;

/** A message can be 200,000 characters, and whoever forwards wants to write something too. */
const MAX_HTML = 150_000;

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * A message as the message box can hold it, which knows no tables, headings or preformatted text.
 * Left to itself it would run the cells of a table into one word.
 */
function editable(html: string) {
  return sanitizeHtml(html)
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/g, (_, text: string) => text.replaceAll('\n', '<br>'))
    .replace(/([^>\s])\s*<\/t[dh]>\s*<t[dh][^>]*>\s*(?!<)/g, '$1 | ')
    .replace(/<t[dh]\b[^>]*>/g, '')
    .replace(/<\/t[dh]>/g, ' ')
    .replace(/<(\/?)(?:table|thead|tbody|tfoot|tr)\b[^>]*>/g, '<$1div>')
    .replace(/<h[1-6]\b[^>]*>/g, '<p><strong>')
    .replace(/<\/h[1-6]>/g, '</strong></p>');
}

const paragraphs = (text: string) =>
  text
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((part) => `<p>${escape(part).replace(/\r?\n/g, '<br>')}</p>`)
    .join('');

/** The text of a message in at most `room` characters of HTML, saying so if that is not all. */
function bodyOf(
  { bodyText, bodyHtml }: { bodyText: string; bodyHtml: string | null },
  room: number,
) {
  const whole = bodyHtml ? editable(bodyHtml) : paragraphs(bodyText);
  if (whole.length <= room) return whole;
  let text = bodyText.slice(0, room);
  while (paragraphs(text).length > room) text = text.slice(0, Math.floor(text.length * 0.8));
  return `${paragraphs(text)}<p>${words.shortened}</p>`;
}

interface Envelope {
  from: string;
  to: string[];
  cc: string[];
}

/** Who a message was from and to, never who was on Bcc. Only the stored mail says so. */
async function envelopeOf(
  storage: Storage,
  ref: string | null,
): Promise<(Omit<Envelope, 'from'> & { from?: string }) | null> {
  if (!ref) return null;
  try {
    const stored = await storage.get(ref);
    if (ref.startsWith('outbox/')) {
      const { from, to, cc } = JSON.parse(stored.toString()) as StoredOutbound;
      const { name, address } = from;
      return { from: name ? `${name} <${address}>` : address, to, cc: cc ?? [] };
    }
    // The headers alone, because the rest can be large.
    const start = stored.subarray(0, 256 * 1024);
    const end = /\r?\n\r?\n/.exec(start.toString('latin1'))?.index ?? start.length;
    const { from, to, cc } = await parseEmail(start.subarray(0, end));
    return { from: from ?? undefined, to, cc };
  } catch {
    // Better without these lines than not at all.
    return null;
  }
}

function writtenAt(date: Date, timeZone: string) {
  const written = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'shortOffset',
    timeZone,
  }).format(date);
  // Bun's date data puts "at" before the time on macOS and a comma on Linux.
  return written.replace(' at ', ', ');
}

interface Wanted {
  conversationId: number;
  /** One message. Without it, the whole conversation. */
  messageId?: number;
  owner: UploadOwner;
  timeZone?: string;
}

/**
 * What a new message begins with to send on a message, or a conversation, to someone else. Its
 * files become uploads of whoever asks, without being copied. Notes are never in it, nor their
 * files, nor anyone who was on Bcc.
 */
export async function prepareForward(
  db: Executor,
  { storage }: { storage: Storage },
  { conversationId, messageId, owner, timeZone = 'UTC' }: Wanted,
): Promise<Forward> {
  const [ticket] = await db
    .select({ subject: conversations.subject, mailbox: mailboxes })
    .from(conversations)
    .innerJoin(mailboxes, eq(mailboxes.id, conversations.mailboxId))
    .where(eq(conversations.id, conversationId));
  if (!ticket) throw new Rejected(strings.errors.conversationNotFound(conversationId), 404);
  const { mailbox } = ticket;
  const thread = await db
    .select({
      id: messages.id,
      direction: messages.direction,
      bodyText: messages.bodyText,
      bodyHtml: messages.bodyHtmlSanitized,
      sentStatus: messages.sentStatus,
      createdAt: messages.createdAt,
      ref: messages.rawMimeRef,
      name: customers.name,
      email: customers.primaryEmail,
    })
    .from(messages)
    .leftJoin(customers, eq(customers.id, messages.authorCustomerId))
    .where(eq(messages.conversationId, conversationId))
    .orderBy(asc(messages.createdAt), asc(messages.id));

  let chosen = thread.filter(
    (m) => m.direction !== 'note' && m.sentStatus !== 'failed' && m.sentStatus !== 'draft',
  );
  if (messageId !== undefined) {
    chosen = thread.filter((m) => m.id === messageId);
    if (chosen.length === 0) {
      throw new Rejected(strings.errors.messageNotInConversation(messageId, conversationId));
    }
    if (chosen[0]!.direction === 'note') throw new Rejected(strings.errors.notesStay);
  }
  if (chosen.length === 0) throw new Rejected(strings.errors.nothingToForward);

  const boxes = await db.select({ address: mailboxes.address }).from(mailboxes);
  /**
   * Our signed reply addresses let whoever has one write into the ticket they are for, so the
   * mailbox's own address takes their place, wherever they are.
   */
  const unsigned = (text: string) =>
    text.replace(/[^\s<>"'(),;:&]{1,64}\+t-\d+-[0-9a-f]{16}@[^\s<>"'(),;:&?]{1,255}/gi, (found) => {
      const box = boxes.find(({ address }) => isReplyAddress(found.toLowerCase(), address));
      return box?.address ?? found;
    });
  const subject = ticket.subject === strings.mail.noSubject ? '' : ticket.subject;

  async function blockOf(message: (typeof thread)[number], room: number) {
    const envelope = await envelopeOf(storage, message.ref);
    const customer = message.name ? `${message.name} <${message.email}>` : message.email;
    const from = message.direction === 'inbound' ? customer : envelope?.from;
    const to = envelope?.to ?? (message.direction === 'inbound' ? [mailbox.address] : []);
    const lines = [
      `${words.from}: ${from ?? mailbox.address}`,
      `${words.date}: ${writtenAt(message.createdAt, timeZone)}`,
      words.about(subject),
      to.length > 0 && `${words.to}: ${to.join(', ')}`,
      !!envelope?.cc.length && `${words.cc}: ${envelope.cc.join(', ')}`,
    ].filter((line) => typeof line === 'string');
    const heading = `<p>${lines.map(escape).join('<br>')}</p>`;
    return unsigned(`<p>${words.marker}</p>${heading}<p></p>${bodyOf(message, room)}`);
  }

  // The latest are kept when they do not all fit.
  const blocks: string[] = [];
  let room = MAX_HTML;
  for (const message of chosen.toReversed()) {
    const block = await blockOf(message, blocks.length === 0 ? MAX_HTML - 5000 : MAX_HTML);
    if (blocks.length > 0 && block.length > room) break;
    blocks.unshift(block);
    room -= block.length;
  }
  const missing = chosen.length - blocks.length;
  if (missing > 0) blocks.unshift(`<p>${words.earlierLeftOut(missing)}</p>`);
  const kept = chosen.slice(missing).map((message) => message.id);

  const files = await db
    .select()
    .from(attachments)
    .where(inArray(attachments.messageId, kept))
    .orderBy(asc(attachments.id));
  const fits: StoredFile[] = [];
  const leftOut: string[] = [];
  let size = 0;
  for (const { filename, contentType, size: bytes, storageKey } of files) {
    if (fits.length >= MAX_FILES || size + bytes > MAX_MESSAGE_BYTES) leftOut.push(filename);
    else {
      fits.push({ filename, contentType, size: bytes, storageKey });
      size += bytes;
    }
  }
  const uploads = await db.transaction(async (tx) => {
    const rows = [];
    for (const file of fits) rows.push(await addUpload(tx, owner, file));
    return rows;
  });

  return {
    subject: /^fwd?:/i.test(subject) ? subject : words.subject(subject).slice(0, 500),
    html: blocks.join('<p></p>'),
    mailboxId: mailbox.id,
    files: uploads,
    leftOut,
  };
}

export interface ForwardedFrom {
  /** The ticket something was sent on from. */
  of: number;
  /** The address of a ticket in the web app. */
  linkTo: (conversationId: number) => string;
}

/** Leaves a note on the original ticket that says who has it now, and where to follow that. */
export function noteForward(
  tx: Tx,
  { of, linkTo }: ForwardedFrom,
  created: number,
  {
    agentId,
    to,
    cc = [],
    bcc = [],
  }: { agentId: number | null; to: string[]; cc?: string[]; bcc?: string[] },
) {
  const url = linkTo(created);
  const people = [...new Set([...to, ...cc].map((address) => address.trim().toLowerCase()))];
  // Whoever is on Bcc is named nowhere, so here too there is only their number.
  const say = (link: (text: string) => string, clean = (text: string) => text) =>
    words.note(people.map(clean), bcc.length, link);
  return addNote(tx, {
    conversationId: of,
    agentId,
    text: say((text) => `${text} (${url})`),
    html: sanitizeHtml(`<p>${say((text) => `<a href="${escape(url)}">${text}</a>`, escape)}</p>`),
  });
}
