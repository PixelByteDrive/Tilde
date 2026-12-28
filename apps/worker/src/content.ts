import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';
import {
  clean,
  cleanLine,
  MAX_FILE_BYTES,
  MAX_FILES,
  safeContentType,
  safeFilename,
} from '@tilde/shared/files';
import { sanitizeHtml as sanitizeEmailHtml } from '@tilde/shared/html';
import { strings } from '@tilde/shared/strings';

// Everything here works on text written by strangers.

const MAX_BODY_CHARS = 1024 * 1024;

export function validAddress(address: string | null | undefined): address is string {
  return (
    !!address &&
    address.length <= 320 &&
    /^[^\s\0\p{Surrogate}]+@[^\s\0\p{Surrogate}]+$/u.test(address)
  );
}

/** The display name an address was given, if any. */
function nameOf(mail: ParsedMail, address: string) {
  const fields: (AddressObject | AddressObject[] | undefined)[] = [
    mail.from,
    mail.replyTo,
    mail.to,
    mail.cc,
  ];
  const entry = fields
    .flatMap((field) => field ?? [])
    .flatMap((object) => object.value)
    .flatMap((value) => value.group ?? [value])
    .find((value) => value.name && value.address?.toLowerCase() === address);
  return cleanLine(entry?.name ?? '', 200) || null;
}

export async function extractContent(raw: Buffer, oversized: boolean) {
  const mail = await simpleParser(raw, {
    skipTextToHtml: true,
    skipImageLinks: true,
    maxHtmlLengthToParse: MAX_BODY_CHARS,
  });
  const notes: string[] = [];
  const files: { filename: string; contentType: string; content: Buffer }[] = [];
  for (const attachment of mail.attachments) {
    const filename = safeFilename(attachment.filename);
    if (files.length >= MAX_FILES || attachment.content.length > MAX_FILE_BYTES) {
      notes.push(strings.mail.attachmentLeft(filename));
    } else {
      files.push({
        filename,
        contentType: safeContentType(attachment.contentType),
        content: attachment.content,
      });
    }
  }
  const html = mail.html && mail.html.length <= MAX_BODY_CHARS ? mail.html : null;
  if (mail.html && !html) notes.push(strings.mail.htmlTooLarge);
  if (oversized) {
    notes.push(strings.mail.tooLarge);
  }
  return {
    subject: cleanLine(mail.subject ?? '', 500) || strings.mail.noSubject,
    nameOf: (address: string) => nameOf(mail, address),
    text: clean([mail.text ?? '', ...notes].join('\n\n').trim(), MAX_BODY_CHARS),
    html: html && !oversized ? clean(sanitizeEmailHtml(html), MAX_BODY_CHARS * 2) : null,
    files: oversized ? [] : files,
  };
}
