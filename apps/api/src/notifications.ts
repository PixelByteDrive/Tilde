import { notificationsFor } from '@tilde/db';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { agentOf, type Deps } from './http';

const since = z.object({ after: z.coerce.number().int().nonnegative().optional() });

export function notificationRoutes(app: FastifyInstance, { db }: Deps) {
  /** Ask first without `after`: what comes back then had already happened. */
  app.get('/notifications', { schema: { querystring: since } }, (request) =>
    notificationsFor(db, agentOf(request), (request.query as z.infer<typeof since>).after),
  );
}
