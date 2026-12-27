import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';
import sanitizeHtml from 'sanitize-html';

// Everything here works on text written by strangers.

const MAX_BODY_CHARS = 1024 * 1024;
const MAX_ATTACHMENTS = 50;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** Cuts to length and removes what Postgres refuses: NUL and lone surrogates. */
export function clean(value: string, max: number) {
  return value
    .slice(0, max)
    .replaceAll('\0', '')
    .replace(/\p{Surrogate}/gu, '\uFFFD');
}

/** A single line, without control or text direction characters. */
export function cleanLine(value: string, max: number) {
  return clean(value.replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim(), max);
}

/**
 * Keeps formatting and links. No scripts, styles, forms or frames, and images lose their
 * source so that opening a ticket never calls out to the sender's server.
 */
export function sanitizeEmailHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags: [
      ...['p', 'br', 'div', 'span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'sub', 'sup', 'small'],
      ...['ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr', 'img'],
      ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
      ...['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
    ],
    allowedAttributes: {
      a: ['href', 'title', 'rel', 'target'],
      img: ['alt', 'width', 'height'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', {
        rel: 'noopener noreferrer nofollow',
        target: '_blank',
      }),
    },
    // Dropped along with their contents, not just their tags.
    nonTextTags: ['script', 'style', 'textarea', 'option', 'title', 'noscript', 'svg', 'math'],
    nestingLimit: 100,
  });
}

export function safeFilename(name: string | undefined) {
  const base = cleanLine((name ?? '').split(/[/\\]/).at(-1)!, 1000).replace(/[<>:"|?*]/g, '_');
  const trimmed = base.replace(/^[. ]+/, '');
  // Keep the end, which holds the extension.
  return clean(trimmed.slice(-200), 200) || 'attachment';
}

const safeContentType = (type: string) =>
  /^[\w.+-]{1,100}\/[\w.+-]{1,100}$/.test(type) ? type.toLowerCase() : 'application/octet-stream';

export function validAddress(address: string | null | undefined): address is string {
  return (
    !!address &&
    address.length <= 320 &&
    /^[^\s\0\p{Surrogate}]+@[^\s\0\p{Surrogate}]+$/u.test(address)
  );
}

/** The display name an address was given, if any. */
function nameOf(mail: ParsedMail, address: string) {
  const fields: (AddressObject | AddressObject[] | undefined)[] = [mail.from, mail.to, mail.cc];
  const entry = fields
    .flatMap((field) => field ?? [])
    .flatMap((object) => object.value)
    .flatMap((value) => value.group ?? [value])
    .find((value) => value.address?.toLowerCase() === address);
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
    if (files.length >= MAX_ATTACHMENTS || attachment.content.length > MAX_ATTACHMENT_BYTES) {
      notes.push(`[Attachment left in the original message: ${filename}]`);
    } else {
      files.push({
        filename,
        contentType: safeContentType(attachment.contentType),
        content: attachment.content,
      });
    }
  }
  const html = mail.html && mail.html.length <= MAX_BODY_CHARS ? mail.html : null;
  if (mail.html && !html) notes.push('[The formatted version was too large to show]');
  if (oversized) {
    notes.push(
      'This message was too large to download. Only its headers were kept, so read it in the mail account.',
    );
  }
  return {
    subject: cleanLine(mail.subject ?? '', 500) || '(no subject)',
    nameOf: (address: string) => nameOf(mail, address),
    text: clean([mail.text ?? '', ...notes].join('\n\n').trim(), MAX_BODY_CHARS),
    html: html && !oversized ? clean(sanitizeEmailHtml(html), MAX_BODY_CHARS * 2) : null,
    files: oversized ? [] : files,
  };
}
