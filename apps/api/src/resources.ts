import {
  type Action,
  DEFAULT_VIEWS,
  mustAllow,
  parseViewFilters,
  permissionFor,
  Rejected,
} from '@tilde/core';
import {
  countView,
  createAgent,
  createMacro,
  createPasswordReset,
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
  renameView,
  restoreAccess,
  setRole,
  updateCustomer,
  updateMacro,
} from '@tilde/db';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { strings } from '@tilde/shared/strings';
import { accountMailbox, sendPasswordLink } from './account-mail';
import { agentOf, type Deps, id, idParams, limit } from './http';

const name = z.string().trim().min(1, strings.errors.fix.name).max(100);
const macro = z.object({
  name,
  actions: z.array(z.record(z.string(), z.unknown())).min(1).max(50),
});
const macroChange = macro.partial().refine((change) => Object.keys(change).length > 0);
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
const newAgent = z.object({
  email: z.email().max(320),
  name,
  /** Defaults to the built-in agent role. */
  roleId: id.optional(),
});
/**
 * One thing at a time. A null password takes their access away. Nobody can set another
 * person's password: they are emailed a link to choose it.
 */
const agentChange = z.union([
  z.strictObject({ roleId: id }),
  z.strictObject({ password: z.null() }),
]);
const tagPage = z.object({ cursor: id.optional(), limit });

export function resourceRoutes(app: FastifyInstance, deps: Deps) {
  const { db } = deps;
  // Not a permission: whoever decides who can do what can do everything.
  const admins = { access: 'admin' } as const;
  const macros = { access: 'macros.manage' } as const;
  /** Your own are always yours to change. The shared ones are checked where they come up. */
  const views = { access: 'anyone' } as const;
  const sharing = ({ principal }: FastifyRequest) => principal.permissions.has('views.share');
  const idOf = (request: { params: unknown }) => (request.params as { id: number }).id;

  app.get('/customers', { schema: { querystring: customerPage } }, (request) => {
    const { q, cursor, limit } = request.query as z.infer<typeof customerPage>;
    return listCustomers(db, { q, before: cursor, limit });
  });
  app.get('/customers/:id', { schema: { params: idParams } }, (request) =>
    getCustomer(db, idOf(request)),
  );
  app.patch(
    '/customers/:id',
    { config: { access: 'customers.edit' }, schema: { params: idParams, body: customerChange } },
    (request) => updateCustomer(db, idOf(request), request.body as z.infer<typeof customerChange>),
  );

  app.get('/tags', { schema: { querystring: tagPage } }, (request) => {
    const { cursor, limit } = request.query as z.infer<typeof tagPage>;
    return listTags(db, { after: cursor, limit });
  });
  app.get('/agents', async () => ({ items: await listAgents(db) }));
  app.post('/agents', { config: admins, schema: { body: newAgent } }, async (request, reply) => {
    // Checked first: without a mailbox they would have no way in.
    await accountMailbox(deps);
    const { roleId: role, ...person } = request.body as z.infer<typeof newAgent>;
    const agent = await createAgent(db, { ...person, role });
    const token = await createPasswordReset(db, agent.id);
    const emailed = await sendPasswordLink(deps, agent, token, 'invite').then(
      () => true,
      (error: Error) => {
        request.log.warn({ name: error.name }, 'Cannot send an invite');
        return false;
      },
    );
    return reply.code(201).send({ ...agent, emailed });
  });
  app.patch(
    '/agents/:id',
    { config: admins, schema: { params: idParams, body: agentChange } },
    async (request, reply) => {
      const change = request.body as z.infer<typeof agentChange>;
      if ('roleId' in change) return setRole(db, idOf(request), change.roleId);
      await removeAccess(db, idOf(request));
      return reply.code(204).send();
    },
  );
  /** Also how someone whose access was removed is let back in. */
  app.post(
    '/agents/:id/password-reset',
    { config: admins, schema: { params: idParams } },
    async (req, reply) => {
      const agent = (await listAgents(db)).find((a) => a.id === idOf(req));
      if (!agent) throw new Rejected(strings.errors.agentNotFound(idOf(req)), 404);
      await accountMailbox(deps);
      const token = await createPasswordReset(db, agent.id);
      const kind = agent.hasAccess && !agent.invited ? 'reset' : 'invite';
      await sendPasswordLink(deps, agent, token, kind).catch((error: Error) => {
        req.log.warn({ name: error.name }, 'Cannot send a reset link');
        throw new Rejected(strings.errors.accountMailFailed, 502);
      });
      await restoreAccess(db, agent.id);
      return reply.code(204).send();
    },
  );
  app.get('/teams', async () => ({ items: await listTeams(db) }));

  app.get('/macros', async (request) => ({
    items: (await listMacros(db)).map((m) => ({
      ...m,
      /** Whether whoever asks may run all of it, as far as can be told without a ticket. */
      allowed: (m.actions as Action[]).every((action) =>
        request.principal.permissions.has(permissionFor(action)),
      ),
    })),
  }));
  app.post('/macros', { config: macros, schema: { body: macro } }, async (request, reply) => {
    const body = request.body as z.infer<typeof macro>;
    const made = await createMacro(db, request.principal, body.name, body.actions);
    return reply.code(201).send(made);
  });
  app.patch(
    '/macros/:id',
    { config: macros, schema: { params: idParams, body: macroChange } },
    (request) => {
      const change = request.body as z.infer<typeof macroChange>;
      return updateMacro(db, request.principal, idOf(request), change);
    },
  );
  app.delete(
    '/macros/:id',
    { config: macros, schema: { params: idParams } },
    async (request, reply) => {
      await deleteMacro(db, idOf(request));
      return reply.code(204).send();
    },
  );

  app.get('/views', async (request) => {
    const agentId = request.principal.agentId ?? 0;
    const saved = await listViews(db, agentId);
    const all = [
      ...DEFAULT_VIEWS.map((v) => ({ id: null, shared: true, ...v })),
      ...saved.map((v) => ({
        id: v.id,
        name: v.name,
        filters: parseViewFilters(v.filters),
        shared: v.ownerId === null,
      })),
    ];
    return {
      items: await Promise.all(
        all.map(async (v) => ({ ...v, ...(await countView(db, v.filters, agentId)) })),
      ),
    };
  });
  app.post('/views', { config: views, schema: { body: view } }, async (request, reply) => {
    const { shared, ...body } = request.body as z.infer<typeof view>;
    if (shared) mustAllow(request.principal.permissions, 'views.share');
    const ownerId = shared ? null : agentOf(request);
    return reply.code(201).send(await createView(db, { ...body, ownerId }));
  });
  app.patch(
    '/views/:id',
    { config: views, schema: { params: idParams, body: z.strictObject({ name }) } },
    (request) => {
      const { name } = request.body as { name: string };
      return renameView(db, idOf(request), name, agentOf(request), sharing(request));
    },
  );
  app.delete(
    '/views/:id',
    { config: views, schema: { params: idParams } },
    async (request, reply) => {
      await deleteView(db, idOf(request), agentOf(request), sharing(request));
      return reply.code(204).send();
    },
  );
}
