import { prepareForward } from '@tilde/db';
import { strings } from '@tilde/shared/strings';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Deps, id, idParams, uploaderOf } from './http';

function isTimeZone(name: string) {
  try {
    return !!new Intl.DateTimeFormat('en', { timeZone: name });
  } catch {
    return false;
  }
}

const wanted = z.object({
  /** One message. Left out for the whole conversation. */
  messageId: id.optional(),
  /** For the dates of messages, such as Europe/Paris. */
  timeZone: z.string().max(100).refine(isTimeZone, strings.errors.badTimeZone).optional(),
});

export function forwardRoutes(app: FastifyInstance, { db, storage }: Deps) {
  /** What to send on, and its files as uploads. Nothing is sent until `POST /conversations`. */
  app.post(
    '/conversations/:id/forward',
    { config: { access: 'tickets.reply' }, schema: { params: idParams, body: wanted } },
    async (request, reply) => {
      const made = await prepareForward(
        db,
        { storage },
        {
          ...(request.body as z.infer<typeof wanted>),
          conversationId: (request.params as z.infer<typeof idParams>).id,
          owner: uploaderOf(request),
        },
      );
      return reply.code(201).send(made);
    },
  );
}
