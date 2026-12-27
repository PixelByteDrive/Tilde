import cookie from '@fastify/cookie';
import swagger from '@fastify/swagger';
import { findApiKey, findSession } from '@tilde/db';
import type { Health } from '@tilde/shared';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { z } from 'zod';
import { authRoutes, SESSION_COOKIE } from './auth';
import { conversationRoutes } from './conversations';
import { type Deps, handleErrors, withinLimit } from './http';
import { resourceRoutes } from './resources';

const SESSION_LIMIT = 600;

export async function buildApp(deps: Deps, options: FastifyServerOptions = {}) {
  const app = Fastify(options);
  const json = (schema: unknown) =>
    schema instanceof z.ZodType
      ? z.toJSONSchema(schema, { io: 'input', target: 'openapi-3.0', unrepresentable: 'any' })
      : schema;

  // Route schemas are written in Zod: it validates them, and the API description is built from them.
  app.setValidatorCompiler(({ schema }) => (data) => {
    const result = (schema as z.ZodType).safeParse(data ?? {});
    return result.success ? { value: result.data } : { error: result.error };
  });
  await app.register(swagger, {
    openapi: {
      info: { title: 'Tilde API', version: '1' },
      components: {
        securitySchemes: {
          apiKey: { type: 'http', scheme: 'bearer' },
          session: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE },
        },
      },
      security: [{ apiKey: [] }, { session: [] }],
    },
    transform: ({ schema = {}, url }) => ({
      url,
      schema: Object.fromEntries(Object.entries(schema).map(([part, s]) => [part, json(s)])),
    }),
  });
  await app.register(cookie);
  handleErrors(app);

  app.decorateRequest('principal');
  app.addHook('onRequest', async (request, reply) => {
    if (request.routeOptions.config.public) return;
    const bearer = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
    const token = request.cookies[SESSION_COOKIE];
    if (bearer) {
      const key = await findApiKey(deps.db, bearer);
      if (key) {
        request.principal = { agentId: key.agentId, bucket: `key:${key.id}`, limit: key.rateLimit };
      }
    } else if (token) {
      const session = await findSession(deps.db, token);
      if (session) {
        const bucket = `agent:${session.agentId}`;
        request.principal = { agentId: session.agentId, bucket, limit: SESSION_LIMIT };
      }
    }
    if (!request.principal) return reply.code(401).send({ error: 'Not signed in' });
    const { bucket, limit } = request.principal;
    if (!(await withinLimit(deps.redis, reply, bucket, limit))) return reply;
  });

  app.get('/health', { config: { public: true } }, (): Health => ({ status: 'ok' }));
  app.get('/openapi.json', { config: { public: true } }, () => app.swagger());
  authRoutes(app, deps);
  conversationRoutes(app, deps);
  resourceRoutes(app, deps);
  return app;
}
