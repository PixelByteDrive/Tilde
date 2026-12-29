import {
  createRule,
  deleteRule,
  listRules,
  type NewRule,
  reorderRules,
  updateRule,
} from '@tilde/db';
import { strings } from '@tilde/shared/strings';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { type Deps, id, idParams } from './http';

const { fix } = strings.errors;
/** Only the outline. What a condition or action may hold is checked as the rule is saved. */
const parts = z.array(z.record(z.string(), z.unknown())).max(50);
const rule = z.strictObject({
  name: z.string().trim().min(1, fix.name).max(100),
  trigger: z.string().max(100),
  conditions: parts,
  actions: parts.min(1, fix.noActions),
  enabled: z.boolean().optional(),
});
const ruleChange = rule.partial().refine((change) => Object.keys(change).length > 0);
const order = z.object({ ids: z.array(id).max(1000) });

/**
 * Rules act on tickets, and can write to customers, without anyone looking. No role limits what
 * they do, so they are for admins only and not a permission.
 */
export function ruleRoutes(app: FastifyInstance, { db }: Deps) {
  const config = { access: 'admin' } as const;
  const idOf = (request: FastifyRequest) => (request.params as { id: number }).id;

  app.get('/rules', { config }, async () => ({ items: await listRules(db) }));
  app.post('/rules', { config, schema: { body: rule } }, async (request, reply) => {
    return reply.code(201).send(await createRule(db, request.body as NewRule));
  });
  app.put('/rules/order', { config, schema: { body: order } }, async (request, reply) => {
    await reorderRules(db, (request.body as z.infer<typeof order>).ids);
    return reply.code(204).send();
  });
  app.patch(
    '/rules/:id',
    { config, schema: { params: idParams, body: ruleChange } },
    async (request) => {
      return updateRule(db, idOf(request), request.body as Partial<NewRule>);
    },
  );
  app.delete('/rules/:id', { config, schema: { params: idParams } }, async (request, reply) => {
    await deleteRule(db, idOf(request));
    return reply.code(204).send();
  });
}
