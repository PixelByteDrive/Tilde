import nodemailer from 'nodemailer';
import type { OutboundMessage, SendResult } from './types';

export interface ServerConfig {
  host: string;
  port: number;
  /** `tls` from the first byte, or `starttls` which must succeed. `none` is for local testing. */
  security: 'tls' | 'starttls' | 'none';
  auth?: { user: string; password: string };
}

function smtpClient(smtp: ServerConfig) {
  return nodemailer.createTransport({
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
  { from, envelopeTo, autoSubmitted, ...message }: OutboundMessage,
): Promise<SendResult> {
  const client = smtpClient(smtp);
  try {
    const info = await client.sendMail({
      ...message,
      from: { address: from.address, name: from.name ?? '' },
      envelope: envelopeTo && { from: from.address, to: envelopeTo },
      headers: autoSubmitted ? { 'Auto-Submitted': 'auto-replied' } : undefined,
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
  const client = smtpClient(smtp);
  try {
    await client.verify();
  } finally {
    client.close();
  }
}
