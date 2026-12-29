import { Rejected } from '@tilde/core';
import { approveSuggestion, discardSuggestion, draftRequest, saveSuggestion } from '@tilde/db';
import { clean } from '@tilde/shared/files';
import { strings } from '@tilde/shared/strings';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { agentOf, type Deps, idParams } from './http';

const MAX_LENGTH = 100_000;
const WAIT_MS = 60_000;
const approval = z.object({ text: z.string().trim().min(1).max(MAX_LENGTH).optional() });

/** Suggested replies: asking the drafter for one, and a person deciding what happens to it. */
export function suggestionRoutes(app: FastifyInstance, { db, storage, secretKey, drafter }: Deps) {
  const config = { access: 'tickets.reply' } as const;
  const idOf = (request: { params: unknown }) => (request.params as z.infer<typeof idParams>).id;

  app.post(
    '/conversations/:id/suggestions',
    { config, schema: { params: idParams } },
    async (request, reply) => {
      if (!drafter) throw new Rejected(strings.errors.noDrafter, 409);
      const asked = await draftRequest(db, idOf(request));
      let text = '';
      try {
        const answer = await drafter.draft(asked, AbortSignal.timeout(WAIT_MS));
        text = clean(answer, MAX_LENGTH).trim();
      } catch (error) {
        // A drafter's errors may quote the conversation.
        request.log.warn({ name: (error as Error).name }, 'Drafter failed');
      }
      if (!text) throw new Rejected(strings.errors.drafterFailed, 502);
      const message = await saveSuggestion(db, idOf(request), text);
      return reply.code(201).send({ id: message.id });
    },
  );

  app.post(
    '/messages/:id/approve',
    { config, schema: { params: idParams, body: approval } },
    async (request, reply) => {
      // A person has to decide, so no key will do, not even a person's own.
      if (request.principal.keyId !== undefined) {
        throw new Rejected(strings.errors.approveInPerson, 403);
      }
      if (!secretKey) return reply.code(503).send({ error: strings.errors.mailNotConfigured });
      const { text } = request.body as z.infer<typeof approval>;
      const message = await approveSuggestion(
        db,
        { storage, secretKey },
        { messageId: idOf(request), agentId: agentOf(request), text },
      );
      return reply.code(202).send({ id: message.id, sentStatus: message.sentStatus });
    },
  );

  app.delete(
    '/messages/:id/suggestion',
    { config, schema: { params: idParams } },
    async (request, reply) => {
      await discardSuggestion(db, idOf(request));
      return reply.code(204).send();
    },
  );
}
