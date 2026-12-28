import { Rejected } from '@tilde/core';
import { getMailbox, listMailboxes } from '@tilde/db';
import { addMailbox, type MailboxSettings, openCredentials } from '@tilde/mailboxes';
import { type ResendConfig, resendReceiving } from '@tilde/transports';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Deps, idParams, requireAdmin } from './http';

const server = z
  .object({
    host: z.string().trim().min(1).max(253),
    port: z.number().int().min(1).max(65535),
    security: z.enum(['tls', 'starttls', 'none']).default('tls'),
  })
  // Without encryption the password would cross the network in clear text.
  .refine((s) => s.security !== 'none' || ['localhost', '127.0.0.1'].includes(s.host), {
    message: 'No encryption is only for a mail server on this machine',
  });
const common = {
  address: z.email().max(320),
  start: z.enum(['fresh', 'import']).default('fresh'),
};
const newMailbox = z.discriminatedUnion('type', [
  z.object({ type: z.literal('resend'), ...common, apiKey: z.string().trim().min(1).max(500) }),
  z.object({
    type: z.literal('smtp-imap'),
    ...common,
    /** Defaults to the address. */
    user: z.string().trim().min(1).max(320).optional(),
    password: z.string().min(1).max(1000),
    imap: server,
    smtp: server,
  }),
]);

function settingsOf(body: z.infer<typeof newMailbox>): MailboxSettings {
  const { address } = body;
  if (body.type === 'resend') return { type: 'resend', config: { address, apiKey: body.apiKey } };
  const auth = { user: body.user ?? address, password: body.password };
  return {
    type: 'smtp-imap',
    config: { imap: { ...body.imap, auth }, smtp: { ...body.smtp, auth } },
  };
}

export function mailboxRoutes(app: FastifyInstance, { db, storage, secretKey }: Deps) {
  app.get('/mailboxes', async () => ({ items: await listMailboxes(db) }));

  app.post('/mailboxes', { schema: { body: newMailbox } }, async (request, reply) => {
    requireAdmin(request);
    const body = request.body as z.infer<typeof newMailbox>;
    const { address, start } = body;
    const settings = settingsOf(body);
    const mailbox = await addMailbox({ db, storage, secretKey }, { address, settings, start });
    return reply.code(201).send({ id: mailbox.id, address: mailbox.address });
  });

  /** For Resend: whether mail can arrive yet, and the DNS record it needs. */
  app.get('/mailboxes/:id/receiving', { schema: { params: idParams } }, async (request) => {
    requireAdmin(request);
    const { id } = request.params as z.infer<typeof idParams>;
    const mailbox = await getMailbox(db, id);
    if (!mailbox) throw new Rejected(`Mailbox ${id} not found`, 404);
    if (mailbox.transportType !== 'resend') throw new Rejected('Only Resend needs a DNS record');
    const config = (await openCredentials(mailbox, storage, secretKey)) as ResendConfig;
    return resendReceiving(config).catch((error: Error) => {
      request.log.warn({ mailboxId: id, reason: error.message }, 'Cannot check receiving');
      throw new Rejected('Resend did not answer. Try again in a moment.');
    });
  });
}
