import { mustAllow } from '@tilde/core';
import { discardDraft, type DraftPlace, listDrafts, saveDraft } from '@tilde/db';
import { clean, MAX_FILES } from '@tilde/shared/files';
import { strings } from '@tilde/shared/strings';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { addresses, agentOf, type Deps, id, idParams, WRITERS } from './http';

const typed = z
  .string()
  .max(2000)
  .transform((text) => clean(text, 2000))
  .default('');
const content = z.object({
  html: z.string().max(200_000).default(''),
  recipients: z
    .object({
      to: addresses.default([]),
      cc: addresses.default([]),
      bcc: addresses.default([]),
      typed: z.object({ to: typed, cc: typed, bcc: typed }).prefault({}),
    })
    .nullable()
    .default(null),
  subject: z
    .string()
    .max(500)
    .transform((text) => clean(text, 500))
    .default(''),
  mailboxId: id.nullable().default(null),
  leaveOutSignature: z.boolean().default(false),
  /** The ticket a new message sends something on from. */
  forwardOf: id.nullable().default(null),
  uploadIds: z.array(id).max(MAX_FILES).default([]),
  /** The version this was written on top of. Null when there was no draft yet. */
  base: z.uuid().nullable(),
  /** What to call this version. Made up when left out. */
  version: z.uuid().optional(),
});
const draftParams = z.object({ id: z.uuid() });
const placeParams = z.object({ id, kind: z.enum(['reply', 'note']) });

/** Everyone's own drafts. Nobody, an admin included, can see another person's. */
export function draftRoutes(app: FastifyInstance, { db }: Deps) {
  const stale = (reply: FastifyReply, draft: unknown) =>
    reply.code(409).send({ error: strings.errors.draftChanged, draft });

  async function save(request: FastifyRequest, reply: FastifyReply, place: DraftPlace) {
    const { base, version, ...rest } = request.body as z.infer<typeof content>;
    const result = await saveDraft(db, agentOf(request), place, rest, { base, version });
    return result.stale ? stale(reply, result.draft) : result.draft;
  }

  app.get('/drafts', async (request) => ({ items: await listDrafts(db, agentOf(request), null) }));

  /** A draft of a new message. The caller chooses its id. */
  app.put(
    '/drafts/:id',
    { config: { access: 'tickets.reply' }, schema: { params: draftParams, body: content } },
    (request, reply) =>
      save(request, reply, { id: (request.params as z.infer<typeof draftParams>).id }),
  );

  const version = z.object({ version: z.uuid() });
  app.delete(
    '/drafts/:id',
    // Also for someone who may no longer send it.
    { config: { access: 'anyone' }, schema: { params: draftParams, querystring: version } },
    async (request, reply) => {
      const { id } = request.params as z.infer<typeof draftParams>;
      const { version: latest } = request.query as z.infer<typeof version>;
      const result = await discardDraft(db, agentOf(request), id, latest);
      return result.stale ? stale(reply, result.draft) : reply.code(204).send();
    },
  );

  app.get('/conversations/:id/drafts', { schema: { params: idParams } }, async (request) => {
    const { id } = request.params as z.infer<typeof idParams>;
    return { items: await listDrafts(db, agentOf(request), id) };
  });

  app.put(
    '/conversations/:id/drafts/:kind',
    { config: { access: WRITERS }, schema: { params: placeParams, body: content } },
    async (request, reply) => {
      const { id, kind } = request.params as z.infer<typeof placeParams>;
      mustAllow(request.principal.permissions, `tickets.${kind}`);
      return save(request, reply, { conversationId: id, kind });
    },
  );
}
