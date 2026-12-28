import { DEFAULT_VIEWS, parseViewFilters } from '@tilde/core';
import {
  countView,
  createAgent,
  createMacro,
  createView,
  deleteMacro,
  deleteView,
  getCustomer,
  listAgents,
  listCustomers,
  listMacros,
  listTags,
  listTeams,
  listViews,
  removeAccess,
  setPassword,
  setRole,
  updateCustomer,
} from '@tilde/db';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { agentOf, type Deps, id, idParams, limit, requireAdmin } from './http';

const name = z.string().trim().min(1).max(100);
const macro = z.object({
  name,
  actions: z.array(z.record(z.string(), z.unknown())).min(1).max(50),
});
const view = z.object({
  name,
  filters: z.record(z.string(), z.unknown()),
  shared: z.boolean().default(false),
});
const customerPage = z.object({ q: z.string().max(200).optional(), cursor: id.optional(), limit });
const customerChange = z.strictObject({
  name: z.string().max(200).optional(),
  customFields: z.record(z.string().max(50), z.string().max(1000)).optional(),
});
const role = z.enum(['admin', 'agent']);
const password = z.string().min(12).max(200);
const newAgent = z.object({
  email: z.email().max(320),
  name,
  password,
  role: role.default('agent'),
});
/** One thing at a time. A null password takes their access away. */
const agentChange = z.union([
  z.strictObject({ role }),
  z.strictObject({ password: password.nullable() }),
]);
const tagPage = z.object({ cursor: id.optional(), limit });

export function resourceRoutes(app: FastifyInstance, { db }: Deps) {
  const idOf = (request: { params: unknown }) => (request.params as { id: number }).id;

  app.get('/customers', { schema: { querystring: customerPage } }, (request) => {
    const { q, cursor, limit } = request.query as z.infer<typeof customerPage>;
    return listCustomers(db, { q, before: cursor, limit });
  });
  app.get('/customers/:id', { schema: { params: idParams } }, (request) =>
    getCustomer(db, idOf(request)),
  );
  app.patch('/customers/:id', { schema: { params: idParams, body: customerChange } }, (request) =>
    updateCustomer(db, idOf(request), request.body as z.infer<typeof customerChange>),
  );

  app.get('/tags', { schema: { querystring: tagPage } }, (request) => {
    const { cursor, limit } = request.query as z.infer<typeof tagPage>;
    return listTags(db, { after: cursor, limit });
  });
  app.get('/agents', async () => ({ items: await listAgents(db) }));
  app.post('/agents', { schema: { body: newAgent } }, async (request, reply) => {
    requireAdmin(request);
    return reply.code(201).send(await createAgent(db, request.body as z.infer<typeof newAgent>));
  });
  app.patch(
    '/agents/:id',
    { schema: { params: idParams, body: agentChange } },
    async (request, reply) => {
      requireAdmin(request);
      const change = request.body as z.infer<typeof agentChange>;
      if ('role' in change) return setRole(db, idOf(request), change.role);
      if (change.password === null) await removeAccess(db, idOf(request));
      else await setPassword(db, idOf(request), change.password);
      return reply.code(204).send();
    },
  );
  app.get('/teams', async () => ({ items: await listTeams(db) }));

  app.get('/macros', async () => ({ items: await listMacros(db) }));
  app.post('/macros', { schema: { body: macro } }, async (request, reply) => {
    requireAdmin(request);
    const body = request.body as z.infer<typeof macro>;
    return reply.code(201).send(await createMacro(db, body.name, body.actions));
  });
  app.delete('/macros/:id', { schema: { params: idParams } }, async (request, reply) => {
    requireAdmin(request);
    await deleteMacro(db, idOf(request));
    return reply.code(204).send();
  });

  app.get('/views', async (request) => {
    const agentId = request.principal.agentId ?? 0;
    const saved = await listViews(db, agentId);
    const all = [
      ...DEFAULT_VIEWS.map((v) => ({ id: null, ...v })),
      ...saved.map((v) => ({ id: v.id, name: v.name, filters: parseViewFilters(v.filters) })),
    ];
    return {
      items: await Promise.all(
        all.map(async (v) => ({ ...v, ...(await countView(db, v.filters, agentId)) })),
      ),
    };
  });
  app.post('/views', { schema: { body: view } }, async (request, reply) => {
    const { shared, ...body } = request.body as z.infer<typeof view>;
    if (shared) requireAdmin(request);
    const ownerId = shared ? null : agentOf(request);
    return reply.code(201).send(await createView(db, { ...body, ownerId }));
  });
  app.delete('/views/:id', { schema: { params: idParams } }, async (request, reply) => {
    await deleteView(db, idOf(request), agentOf(request), request.principal.admin);
    return reply.code(204).send();
  });
}
