import { createRole, deleteRole, listRoles, updateRole } from '@tilde/db';
import { PERMISSIONS } from '@tilde/shared/permissions';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Deps, idParams } from './http';

const role = z.strictObject({
  name: z.string().trim().min(1).max(50),
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length),
});
const change = role.partial();

/** All for admins only, or people could give themselves more than they were given. */
export function roleRoutes(app: FastifyInstance, { db }: Deps) {
  const config = { access: 'admin' } as const;

  app.get('/roles', { config }, async () => ({ items: await listRoles(db) }));

  app.post('/roles', { config, schema: { body: role } }, async (request, reply) =>
    reply.code(201).send(await createRole(db, request.body as z.infer<typeof role>)),
  );

  app.patch(
    '/roles/:id',
    { config, schema: { params: idParams, body: change } },
    async (request, reply) => {
      const { id } = request.params as z.infer<typeof idParams>;
      await updateRole(db, id, request.body as z.infer<typeof change>);
      return reply.code(204).send();
    },
  );

  app.delete('/roles/:id', { config, schema: { params: idParams } }, async (request, reply) => {
    await deleteRole(db, (request.params as z.infer<typeof idParams>).id);
    return reply.code(204).send();
  });
}
