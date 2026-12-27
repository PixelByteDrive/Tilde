import type { Health } from '@tilde/shared';
import Fastify, { type FastifyServerOptions } from 'fastify';

export function buildApp(options: FastifyServerOptions = {}) {
  const app = Fastify(options);
  app.get('/health', (): Health => ({ status: 'ok' }));
  return app;
}
