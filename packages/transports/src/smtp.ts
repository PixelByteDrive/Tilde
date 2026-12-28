import nodemailer from 'nodemailer';
import { connectionProblem } from './problem';
import type { OutboundMessage, SendResult } from './types';

export interface ServerConfig {
  host: string;
  port: number;
  /** `tls` from the first byte, or `starttls` which must succeed. `none` is for local testing. */
  security: 'tls' | 'starttls' | 'none';
  auth?: { user: string; password: string };
}

/** Someone is waiting on the answer when settings are checked, so give up sooner than usual. */
export const CHECK_TIMEOUTS = { connectionTimeout: 15_000, greetingTimeout: 15_000 };

function smtpClient(smtp: ServerConfig, timeouts?: typeof CHECK_TIMEOUTS) {
  return nodemailer.createTransport({
    ...timeouts,
    host: smtp.host,
    port: smtp.port,
    secure: smtp.security === 'tls',
    requireTLS: smtp.security === 'starttls',
    ignoreTLS: smtp.security === 'none',
    auth: smtp.auth && { user: smtp.auth.user, pass: smtp.auth.password },
  });
}

export async function sendSmtp(
  smtp: ServerConfig,
  { from, envelopeTo, autoSubmitted, headers, attachments, ...message }: OutboundMessage,
): Promise<SendResult> {
  const client = smtpClient(smtp);
  try {
    // Nodemailer delivers to `bcc` and writes no header for it.
    const info = await client.sendMail({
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
    });
    return { rejected: info.rejected.map(String) };
  } finally {
    client.close();
  }
}

export async function verifySmtp(smtp: ServerConfig) {
  const client = smtpClient(smtp, CHECK_TIMEOUTS);
  try {
    await client.verify();
  } catch (error) {
    throw connectionProblem('SMTP', error);
  } finally {
    client.close();
  }
}
