import { FILTER_MODES, Rejected } from '@tilde/core';
import { getMailbox, listMailboxes, setFilterMode, setFromName } from '@tilde/db';
import {
  addMailbox,
  type MailboxSettings,
  openCredentials,
  setWebhookSecret,
} from '@tilde/mailboxes';
import { type ResendConfig, resendReceiving } from '@tilde/transports';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { strings } from '@tilde/shared/strings';
import { type Deps, idParams } from './http';

const server = z
  .object({
    host: z.string().trim().min(1).max(253),
    port: z.number().int().min(1).max(65535),
    security: z.enum(['tls', 'starttls', 'none']).default('tls'),
  })
  // Without encryption the password would cross the network in clear text.
  .refine((s) => s.security !== 'none' || ['localhost', '127.0.0.1'].includes(s.host), {
    message: strings.errors.unencryptedRemote,
  });
const common = {
  address: z.email().max(320),
  start: z.enum(['fresh', 'import']).default('fresh'),
};
const webhook = z.object({
  secret: z
    .string()
    .trim()
    .regex(/^whsec_[A-Za-z0-9+/]{16,200}={0,2}$/, strings.errors.badWebhookSecret),
});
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

const change = z
  .strictObject({
    fromName: z
      .string()
      .trim()
      .max(100)
      // A line break would start a new mail header.
      .regex(/^[^\p{Cc}]*$/u, strings.errors.badSenderName),
    filterMode: z.enum(FILTER_MODES),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0);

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
  // Not a permission, because the links to choose a password are sent through a mailbox.
  const config = { access: 'admin' } as const;

  app.get('/mailboxes', async () => ({ items: await listMailboxes(db) }));

  app.post('/mailboxes', { config, schema: { body: newMailbox } }, async (request, reply) => {
    const body = request.body as z.infer<typeof newMailbox>;
    const { address, start } = body;
    const settings = settingsOf(body);
    const mailbox = await addMailbox({ db, storage, secretKey }, { address, settings, start });
    return reply.code(201).send({ id: mailbox.id, address: mailbox.address });
  });

  app.patch(
    '/mailboxes/:id',
    { config, schema: { params: idParams, body: change } },
    async (request, reply) => {
      const { id } = request.params as z.infer<typeof idParams>;
      const { fromName, filterMode } = request.body as z.infer<typeof change>;
      if (fromName !== undefined) await setFromName(db, id, fromName || null);
      if (filterMode !== undefined) await setFilterMode(db, id, filterMode);
      return reply.code(204).send();
    },
  );

  /** For Resend: whether mail can arrive yet, and the DNS record it needs. */
  app.get('/mailboxes/:id/receiving', { config, schema: { params: idParams } }, async (request) => {
    const { id } = request.params as z.infer<typeof idParams>;
    const mailbox = await getMailbox(db, id);
    if (!mailbox) throw new Rejected(strings.errors.mailboxNotFound(id), 404);
    if (mailbox.transportType !== 'resend') throw new Rejected(strings.errors.notResend);
    const config = (await openCredentials(mailbox, storage, secretKey)) as ResendConfig;
    const receiving = await resendReceiving(config).catch((error: Error) => {
      request.log.warn({ mailboxId: id, reason: error.message }, 'Cannot check receiving');
      throw new Rejected(strings.errors.resendSilent);
    });
    return { ...receiving, webhook: Boolean(config.webhookSecret) };
  });

  app.put(
    '/mailboxes/:id/webhook',
    { config, schema: { params: idParams, body: webhook } },
    async (request, reply) => {
      const { id } = request.params as z.infer<typeof idParams>;
      const { secret } = request.body as z.infer<typeof webhook>;
      await setWebhookSecret({ db, storage, secretKey }, id, secret);
      return reply.code(204).send();
    },
  );
}
