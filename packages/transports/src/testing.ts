import { simpleParser } from 'mailparser';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import nodemailer from 'nodemailer';
import { expect, vi } from 'vitest';
import type { OutboundMessage } from './types';

/** Stand-ins for mail services, for tests. What they send goes to Mailpit. */

export interface Call {
  method: string;
  url: URL;
  headers: IncomingMessage['headers'];
  body: Buffer;
}

/** Answer with an object for JSON, a string or bytes as they are, or undefined for 404. */
export type Handler = (call: Call, response: ServerResponse) => unknown;

export async function fakeService(handler: Handler) {
  let origin = '';
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const url = new URL(request.url!, origin);
    const call = {
      method: request.method!,
      url,
      headers: request.headers,
      body: Buffer.concat(chunks),
    };
    const answer = await handler(call, response);
    if (response.writableEnded) return;
    if (answer === undefined) response.statusCode = 404;
    response.end(
      typeof answer === 'string' || Buffer.isBuffer(answer) ? answer : JSON.stringify(answer ?? {}),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: origin,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const relay = () => nodemailer.createTransport({ host: '127.0.0.1', port: 1026, ignoreTLS: true });

/** Sends MIME on to Mailpit, to the recipients given or else those in its headers. */
export async function forward(mime: Buffer, to?: string[]) {
  const parsed = await simpleParser(mime);
  const named = [parsed.to, parsed.cc, parsed.bcc]
    .flat()
    .flatMap((list) => list?.value.map((a) => a.address!) ?? []);
  // Services that read the headers take the Bcc one out before passing mail on.
  const raw = Buffer.from(
    mime.toString('latin1').replace(/^Bcc:.*\r\n(?:[ \t].*\r\n)*/im, ''),
    'latin1',
  );
  const client = relay();
  await client.sendMail({
    envelope: { from: parsed.from!.value[0]!.address!, to: to ?? named },
    raw,
  });
  client.close();
}

async function mailpit(path: string) {
  const response = await fetch(`http://127.0.0.1:8026/api/v1/${path}`);
  if (!response.ok) throw new Error(`Mailpit: HTTP ${response.status}`);
  return response;
}

/** The raw MIME of a sent message, once Mailpit has it. */
export const received = (message: OutboundMessage) =>
  vi.waitFor(async () => {
    const query = encodeURIComponent(`subject:"${message.subject}"`);
    const found = (await (await mailpit(`search?query=${query}`)).json()) as {
      messages: { ID: string }[];
    };
    expect(found.messages).toHaveLength(1);
    return (await mailpit(`message/${found.messages[0]!.ID}/raw`)).text();
  });

let clock = Date.now() - 60 * 60_000;
/** Each a second after the last, as the order of arrival. */
export const nextTime = () => (clock += 1000);

export const rawMail = (to: string, messageId: string, text = 'Help!') =>
  `Message-ID: ${messageId}\r\nTo: ${to}\r\nSubject: Question\r\n\r\n${text}`;
