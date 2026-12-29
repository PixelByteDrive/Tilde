import { getMailbox } from '@tilde/db';
import { MAIL_ARRIVED, openCredentials, spoolOf } from '@tilde/mailboxes';
import type { PostmarkConfig, ResendConfig } from '@tilde/transports';
import type { FastifyInstance } from 'fastify';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { z } from 'zod';
import { strings } from '@tilde/shared/strings';
import { type Deps, idParams, withinLimit } from './http';

/** How old or new a signed time may be, so that a captured request stops working. */
const TOLERANCE_S = 5 * 60;

/** Resend signs with Svix: HMAC-SHA256 of "id.time.body", keyed by the decoded secret. */
function signedBy(secret: string, headers: Record<string, unknown>, body: Buffer) {
  const id = String(headers['svix-id'] ?? '');
  const time = String(headers['svix-timestamp'] ?? '');
  if (!id || !(Math.abs(Date.now() / 1000 - Number(time)) <= TOLERANCE_S)) return false;
  const expected = createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64'))
    .update(`${id}.${time}.`)
    .update(body)
    .digest();
  // Several signatures are sent while a secret is being replaced.
  return String(headers['svix-signature'] ?? '')
    .split(' ')
    .some((entry) => {
      const [version, value] = entry.split(',');
      const given = Buffer.from(value ?? '', 'base64');
      return (
        version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected)
      );
    });
}

/** Whether a Basic authorization header carries the password. */
function hasPassword(header: string | undefined, password: string) {
  const given = Buffer.from(/^Basic (\S+)$/.exec(header ?? '')?.[1] ?? '', 'base64').toString();
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given.slice(given.indexOf(':') + 1)), digest(password));
}

function rawEmailOf(body: string) {
  try {
    const { RawEmail } = JSON.parse(body) as { RawEmail?: unknown };
    return typeof RawEmail === 'string' && RawEmail ? RawEmail : null;
  } catch {
    return null;
  }
}

/**
 * Where Postmark delivers mail, and Resend says that mail has arrived. Nothing in a
 * Resend request is used but its signature: the worker then reads the mail through Resend's API,
 * as it does when polling. A Postmark request holds the mail itself, which waits in a spool.
 */
export function inboundRoutes(app: FastifyInstance, { db, storage, redis, secretKey }: Deps) {
  // Its own scope, because the signature covers the bytes as sent, not the parsed JSON.
  void app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) =>
      done(null, body),
    );
    scope.post(
      '/inbound/postmark/:id',
      {
        config: { public: true },
        schema: { params: idParams },
        // Postmark passes mail of up to 35 MB, which grows inside JSON.
        bodyLimit: 80 * 1024 * 1024,
        // Before the body is read, so that only Postmark can have it held in memory.
        onRequest: async (request, reply) => {
          if (!(await withinLimit(redis, reply, `inbound:${request.ip}`, 600))) return reply;
          const { id } = idParams.parse(request.params);
          const mailbox = await getMailbox(db, id);
          const expected =
            mailbox?.transportType === 'postmark'
              ? ((await openCredentials(mailbox, storage, secretKey)) as PostmarkConfig)
                  .webhookSecret
              : undefined;
          if (!expected || !hasPassword(request.headers.authorization, expected)) {
            return reply.code(401).send({ error: strings.errors.badSignature });
          }
        },
      },
      async (request, reply) => {
        const { id } = request.params as z.infer<typeof idParams>;
        const body = Buffer.isBuffer(request.body) ? request.body.toString() : '';
        const raw = rawEmailOf(body);
        // Postmark tries again, so nothing is lost while the setting is put right.
        if (!raw) {
          request.log.warn({ mailboxId: id }, strings.errors.postmarkNoRawEmail);
          return reply.code(422).send({ error: strings.errors.postmarkNoRawEmail });
        }
        await storage.spool(spoolOf(id)).add(Buffer.from(raw));
        await redis.publish(MAIL_ARRIVED, String(id));
        return reply.code(200).send({});
      },
    );
    scope.post(
      '/inbound/resend/:id',
      { config: { public: true }, schema: { params: idParams } },
      async (request, reply) => {
        if (!(await withinLimit(redis, reply, `inbound:${request.ip}`, 600))) return reply;
        const { id } = request.params as z.infer<typeof idParams>;
        const mailbox = await getMailbox(db, id);
        const secret =
          mailbox?.transportType === 'resend'
            ? ((await openCredentials(mailbox, storage, secretKey)) as ResendConfig).webhookSecret
            : undefined;
        const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
        // One answer for every failure, so that it does not say which mailboxes exist.
        if (!secret || !signedBy(secret, request.headers, body)) {
          return reply.code(401).send({ error: strings.errors.badSignature });
        }
        await redis.publish(MAIL_ARRIVED, String(id));
        return reply.code(204).send();
      },
    );
  });
}
