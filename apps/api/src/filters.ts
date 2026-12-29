import { FILTER_MODES } from '@tilde/core';
import { addFilter, deleteFilter, listFilters, listHeld, releaseHeld } from '@tilde/db';
import { MAIL_ARRIVED } from '@tilde/mailboxes';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Deps, id, idParams, limit } from './http';

const filter = z.strictObject({
  list: z.enum(FILTER_MODES),
  /** An address or a domain. */
  value: z.string().trim().min(1).max(320),
  /** Left out, or null, for every mailbox. */
  mailboxId: id.nullable().optional(),
});
const page = z.object({ before: id.optional(), limit });

/** For admins only, because a filter can keep customers' mail from the team. */
export function filterRoutes(app: FastifyInstance, { db, redis }: Deps) {
  const config = { access: 'admin' } as const;

  app.get('/filters', { config }, async () => ({ items: await listFilters(db) }));
  app.post('/filters', { config, schema: { body: filter } }, async (request, reply) => {
    await addFilter(db, request.body as z.infer<typeof filter>);
    return reply.code(204).send();
  });
  app.delete('/filters/:id', { config, schema: { params: idParams } }, async (request, reply) => {
    await deleteFilter(db, (request.params as z.infer<typeof idParams>).id);
    return reply.code(204).send();
  });

  app.get('/held', { config, schema: { querystring: page } }, async (request) => ({
    items: await listHeld(db, request.query as z.infer<typeof page>),
  }));
  /** The worker files it, so the ticket appears a moment later. */
  app.post(
    '/held/:id/release',
    { config, schema: { params: idParams } },
    async (request, reply) => {
      const mailboxId = await releaseHeld(db, (request.params as z.infer<typeof idParams>).id);
      await redis.publish(MAIL_ARRIVED, String(mailboxId));
      return reply.code(202).send();
    },
  );
}
