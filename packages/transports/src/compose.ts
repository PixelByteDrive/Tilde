import MailComposer from 'nodemailer/lib/mail-composer';
import type { OutboundMessage } from './types';

/** An outbound message the way nodemailer takes it. */
export function mailOptions({
  from,
  envelopeTo,
  autoSubmitted,
  headers,
  attachments,
  ...message
}: OutboundMessage) {
  return {
    ...message,
    from: { address: from.address, name: from.name ?? '' },
    envelope: envelopeTo && { from: from.address, to: envelopeTo },
    attachments: attachments?.map(({ contentType, ...file }) => ({
      ...file,
      // Mail has rules of its own for what is inside these types, which would change the bytes.
      contentType: /^(message|multipart)\//.test(contentType)
        ? 'application/octet-stream'
        : contentType,
      contentDisposition: 'attachment' as const,
      contentTransferEncoding: 'base64' as const,
    })),
    headers: { ...headers, ...(autoSubmitted && { 'Auto-Submitted': 'auto-replied' }) },
    // Message content must never make the server read local files or URLs.
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}

/** Everyone a message goes to. */
export const recipientsOf = ({ envelopeTo, to, cc = [], bcc = [] }: OutboundMessage) =>
  envelopeTo ?? [...to, ...cc, ...bcc];

/**
 * The message as MIME, for services that take it whole. Keep the Bcc header only for a service
 * that reads recipients from the headers, and takes it out itself.
 */
export function composeMime(message: OutboundMessage, { keepBcc = false } = {}): Promise<Buffer> {
  const node = new MailComposer(mailOptions(message)).compile();
  node.keepBcc = keepBcc;
  return node.build();
}
