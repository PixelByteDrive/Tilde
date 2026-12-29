import { Rejected } from '@tilde/core';
import { getMailbox, listMailboxes, setFromName } from '@tilde/db';
import {
  addMailbox,
  type MailboxSettings,
  openCredentials,
  setWebhookSecret,
} from '@tilde/mailboxes';
import { type PostmarkConfig, type ResendConfig, resendReceiving } from '@tilde/transports';
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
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
export const common = {
  address: z.email().max(320),
  start: z.enum(['fresh', 'import']).default('fresh'),
};
export const secret = z.string().trim().min(1).max(500);
const hostname = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, strings.errors.badDomain)
  .max(253);
const webhook = z.object({
  secret: z
    .string()
    .trim()
    .regex(/^whsec_[A-Za-z0-9+/]{16,200}={0,2}$/, strings.errors.badWebhookSecret),
});
const newMailbox = z.discriminatedUnion('type', [
  z.object({ type: z.literal('resend'), ...common, apiKey: secret }),
  z.object({ type: z.literal('postmark'), ...common, serverToken: secret }),
  z.object({
    type: z.literal('mailgun'),
    ...common,
    apiKey: secret,
    domain: hostname,
    region: z.enum(['us', 'eu']).default('us'),
  }),
  z.object({
    type: z.literal('ses'),
    ...common,
    accessKeyId: secret,
    secretAccessKey: secret,
    // Goes into the hostname requests are signed for.
    region: z.string().regex(/^[a-z]{2}(-[a-z]+)+-\d$/, strings.errors.badRegion),
    bucket: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, strings.errors.badBucket),
    prefix: z.string().trim().max(500).optional(),
  }),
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

const sender = z.strictObject({
  fromName: z
    .string()
    .trim()
    .max(100)
    // A line break would start a new mail header.
    .regex(/^[^\p{Cc}]*$/u, strings.errors.badSenderName),
});

function settingsOf(body: z.infer<typeof newMailbox>): MailboxSettings {
  const { address } = body;
  switch (body.type) {
    case 'resend':
      return { type: body.type, config: { address, apiKey: body.apiKey } };
    case 'postmark': {
      // Postmark signs nothing, so the webhook's URL carries a password of our making.
      const webhookSecret = randomBytes(24).toString('base64url');
      return { type: body.type, config: { serverToken: body.serverToken, webhookSecret } };
    }
    case 'mailgun': {
      const { apiKey, domain, region } = body;
      return { type: body.type, config: { address, apiKey, domain, region } };
    }
    case 'ses': {
      const { accessKeyId, secretAccessKey, region, bucket, prefix } = body;
      const config = { accessKeyId, secretAccessKey, region, bucket, prefix };
      return { type: body.type, config };
    }
    case 'smtp-imap': {
      const auth = { user: body.user ?? address, password: body.password };
      return {
        type: body.type,
        config: { imap: { ...body.imap, auth }, smtp: { ...body.smtp, auth } },
      };
    }
  }
}

export function mailboxRoutes(app: FastifyInstance, deps: Deps) {
  const { db, storage, secretKey, publicUrl } = deps;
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
    { config, schema: { params: idParams, body: sender } },
    async (request, reply) => {
      const { id } = request.params as z.infer<typeof idParams>;
      const { fromName } = request.body as z.infer<typeof sender>;
      await setFromName(db, id, fromName || null);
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

  /** For Postmark: the URL to give it, password and all. */
  app.get('/mailboxes/:id/webhook', { config, schema: { params: idParams } }, async (request) => {
    const { id } = request.params as z.infer<typeof idParams>;
    const mailbox = await getMailbox(db, id);
    if (!mailbox) throw new Rejected(strings.errors.mailboxNotFound(id), 404);
    if (mailbox.transportType !== 'postmark') throw new Rejected(strings.errors.notPostmark);
    const { webhookSecret } = (await openCredentials(
      mailbox,
      storage,
      secretKey,
    )) as PostmarkConfig;
    const url = new URL(`${publicUrl}/api/inbound/postmark/${id}`);
    url.username = 'postmark';
    url.password = webhookSecret;
    return { url: url.href };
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
