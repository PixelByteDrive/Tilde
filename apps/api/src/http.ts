import { Rejected } from '@tilde/core';
import type { Db, UploadOwner } from '@tilde/db';
import { isAddress } from '@tilde/shared/addresses';
import type { FileStorage } from '@tilde/storage';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { strings } from '@tilde/shared/strings';

export interface Deps {
  db: Db;
  storage: FileStorage;
  redis: Redis;
  secretKey: string | undefined;
  secureCookies?: boolean;
  publicUrl: string;
}

export interface Principal {
  /** Null for an integration key. */
  agentId: number | null;
  /** Set when a key was used, whoever it belongs to. */
  keyId?: number;
  /** Integration keys are never admins. */
  admin: boolean;
  bucket: string;
  limit: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal;
  }
  interface FastifyContextConfig {
    /** No key or session needed. */
    public?: boolean;
  }
}

export const id = z.coerce.number().int().positive();
export const idParams = z.object({ id });
export const password = z.string().min(12).max(200);
export const address = z
  .string()
  .refine(isAddress, strings.errors.badRecipients)
  .meta({ format: 'email' });
export const addresses = z.array(address).max(500);
export const limit = z.coerce.number().int().min(1).max(200).default(50);

/** Counts a use in the current minute. False, with a 429 sent, when over the limit. */
export async function withinLimit(redis: Redis, reply: FastifyReply, bucket: string, max: number) {
  const now = Date.now();
  const key = `rate:${bucket}:${Math.floor(now / 60_000)}`;
  const [[, count]] = (await redis.multi().incr(key).expire(key, 60).exec()) as [[null, number]];
  if (count <= max) return true;
  await reply
    .code(429)
    .header('Retry-After', Math.ceil((60_000 - (now % 60_000)) / 1000))
    .send({ error: strings.errors.tooManyRequests });
  return false;
}

/** For routes that only make sense for a person. */
export function agentOf(request: FastifyRequest): number {
  const { agentId } = request.principal;
  if (agentId === null) throw new Rejected(strings.errors.needsAgent, 409);
  return agentId;
}

/** Whose uploads these are: a person's, whichever key they use, or an integration key's own. */
export function uploaderOf({ principal }: FastifyRequest): UploadOwner {
  const { agentId, keyId } = principal;
  return agentId === null ? { apiKeyId: keyId! } : { agentId };
}

export function requireAdmin(request: FastifyRequest) {
  if (!request.principal.admin) throw new Rejected(strings.errors.adminOnly, 403);
}

export function handleErrors(app: FastifyInstance) {
  app.setErrorHandler(
    (error: Error & { statusCode?: number; validation?: unknown }, req, reply) => {
      if (error instanceof Rejected) {
        return reply.code(error.status).send({ error: error.message });
      }
      if (error instanceof z.ZodError) {
        return reply.code(400).send({ error: z.prettifyError(error) });
      }
      if (error.statusCode && error.statusCode < 500) {
        return reply.code(error.statusCode).send({ error: error.message });
      }
      const code = (error.cause as { code?: string } | undefined)?.code;
      if (code === '23503') return reply.code(400).send({ error: strings.errors.unknownReference });
      if (code === '23505') return reply.code(409).send({ error: strings.errors.alreadyExists });
      // Database errors quote their parameters, which hold mail. Log only what kind it was.
      req.log.error({ name: error.name, code }, 'Request failed');
      return reply.code(500).send({ error: strings.errors.internal });
    },
  );
}
