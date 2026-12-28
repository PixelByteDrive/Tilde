import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';

/** Why a message must never get an automatic reply, or null if a person wrote it. */
export type Automated = 'bounce' | 'auto-reply' | 'suppress-requested' | null;

export interface ParsedEmail {
  messageId: string | null;
  inReplyTo: string[];
  references: string[];
  /** Addresses are lowercased. */
  from: string | null;
  to: string[];
  cc: string[];
  replyTo: string[];
  /** Where the server says it put the message, which survives a rewritten To. */
  deliveredTo: string[];
  subject: string;
  automated: Automated;
  /** What `accountMark` wrote, on an account email Tilde sent. */
  accountMark: string;
}

function headerValue(mail: ParsedMail, key: string): string {
  return mail.headerLines
    .filter((header) => header.key === key)
    .map((header) => header.line.slice(header.line.indexOf(':') + 1).trim())
    .join(' ');
}

const messageIdsIn = (value: string) => value.match(/<[^<>\s]+>/g) ?? [];

function addresses(field: AddressObject | AddressObject[] | undefined): string[] {
  return [field ?? []]
    .flat()
    .flatMap((object) => object.value)
    .flatMap((entry) => entry.group ?? [entry])
    .flatMap((entry) => (entry.address ? [entry.address.toLowerCase()] : []));
}

function automated(mail: ParsedMail, from: string | null): Automated {
  const isReport = /report-type="?delivery-status/i.test(headerValue(mail, 'content-type'));
  if (from?.startsWith('mailer-daemon@') || isReport) return 'bounce';
  const submitted = headerValue(mail, 'auto-submitted').toLowerCase();
  if (submitted && !submitted.startsWith('no')) return 'auto-reply';
  return headerValue(mail, 'x-auto-response-suppress') ? 'suppress-requested' : null;
}

export async function parseEmail(raw: Buffer): Promise<ParsedEmail> {
  const mail = await simpleParser(raw, {
    skipHtmlToText: true,
    skipTextToHtml: true,
    skipImageLinks: true,
  });
  const from = addresses(mail.from)[0] ?? null;
  return {
    messageId: messageIdsIn(headerValue(mail, 'message-id'))[0] ?? null,
    inReplyTo: messageIdsIn(headerValue(mail, 'in-reply-to')),
    references: messageIdsIn(headerValue(mail, 'references')),
    from,
    to: addresses(mail.to),
    cc: addresses(mail.cc),
    replyTo: addresses(mail.replyTo),
    deliveredTo: (headerValue(mail, 'delivered-to').match(/[^\s<>,]+@[^\s<>,]+/g) ?? []).map(
      (address) => address.toLowerCase(),
    ),
    subject: mail.subject ?? '',
    automated: automated(mail, from),
    accountMark: headerValue(mail, 'x-tilde-account'),
  };
}
