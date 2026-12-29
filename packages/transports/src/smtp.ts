import nodemailer from 'nodemailer';
import { mailOptions } from './compose';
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

export async function sendSmtp(smtp: ServerConfig, message: OutboundMessage): Promise<SendResult> {
  const client = smtpClient(smtp);
  try {
    // Nodemailer delivers to `bcc` and writes no header for it.
    const info = await client.sendMail(mailOptions(message));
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
