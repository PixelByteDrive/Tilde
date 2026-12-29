import cookie from '@fastify/cookie';
import swagger from '@fastify/swagger';
import { findApiKey, findSession } from '@tilde/db';
import type { Health } from '@tilde/shared';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { z } from 'zod';
import { strings } from '@tilde/shared/strings';
import { ruleRoutes } from './automation';
import { authRoutes, SESSION_COOKIE } from './auth';
import { bulkRoutes } from './bulk';
import { conversationRoutes } from './conversations';
import { draftRoutes } from './drafts';
import { checkAccess, type Deps, handleErrors, requireAccessRules, withinLimit } from './http';
import { forwardRoutes } from './forward';
import { inboundRoutes } from './inbound';
import { mailboxRoutes } from './mailboxes';
import { notificationRoutes } from './notifications';
import { oauthRoutes } from './oauth';
import { resourceRoutes } from './resources';
import { roleRoutes } from './roles';
import { suggestionRoutes } from './suggestions';
import { uploadRoutes } from './uploads';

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
      info: { title: strings.apiTitle, version: '1' },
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

  requireAccessRules(app);
  app.decorateRequest('principal');
  app.addHook('onRequest', async (request, reply) => {
    if (request.routeOptions.config.public) return;
    const bearer = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
    const token = request.cookies[SESSION_COOKIE];
    if (bearer) {
      const key = await findApiKey(deps.db, bearer);
      if (key) {
        const { id: keyId, agentId, admin, rateLimit: limit } = key;
        const permissions = new Set(key.permissions);
        const bucket = `key:${keyId}`;
        request.principal = { agentId, keyId, admin, permissions, bucket, limit };
      }
    } else if (token) {
      const session = await findSession(deps.db, token);
      if (session) {
        const { agentId, admin } = session;
        const permissions = new Set(session.permissions);
        const bucket = `agent:${agentId}`;
        request.principal = { agentId, admin, permissions, bucket, limit: SESSION_LIMIT };
      }
    }
    if (!request.principal) return reply.code(401).send({ error: strings.errors.notSignedIn });
    const { bucket, limit } = request.principal;
    if (!(await withinLimit(deps.redis, reply, bucket, limit))) return reply;
    checkAccess(request);
  });

  app.get('/health', { config: { public: true } }, (): Health => ({ status: 'ok' }));
  app.get('/openapi.json', { config: { public: true } }, () => app.swagger());
  authRoutes(app, deps);
  bulkRoutes(app, deps);
  conversationRoutes(app, deps);
  forwardRoutes(app, deps);
  notificationRoutes(app, deps);
  draftRoutes(app, deps);
  suggestionRoutes(app, deps);
  uploadRoutes(app, deps);
  mailboxRoutes(app, deps);
  oauthRoutes(app, deps);
  inboundRoutes(app, deps);
  resourceRoutes(app, deps);
  roleRoutes(app, deps);
  ruleRoutes(app, deps);
  return app;
}
