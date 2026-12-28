import { listAgents, login, logout } from '@tilde/db';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { strings } from '@tilde/shared/strings';
import { type Deps, withinLimit } from './http';

export const SESSION_COOKIE = 'tilde_session';

const credentials = z.object({ email: z.email().max(320), password: z.string().min(1).max(200) });

export function authRoutes(app: FastifyInstance, { db, redis, secureCookies }: Deps) {
  const cookie = {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: !!secureCookies,
  } as const;

  app.post(
    '/auth/login',
    { config: { public: true }, schema: { body: credentials } },
    async (request, reply) => {
      const { email, password } = request.body as z.infer<typeof credentials>;
      if (!(await withinLimit(redis, reply, `login-ip:${request.ip}`, 30))) return reply;
      if (!(await withinLimit(redis, reply, `login:${email.toLowerCase()}`, 10))) return reply;
      const token = await login(db, email, password);
      if (!token) return reply.code(401).send({ error: strings.errors.wrongCredentials });
      return reply
        .setCookie(SESSION_COOKIE, token, { ...cookie, maxAge: 14 * 86_400 })
        .code(204)
        .send();
    },
  );

  app.post('/auth/logout', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) await logout(db, token);
    return reply.clearCookie(SESSION_COOKIE, cookie).code(204).send();
  });

  app.get('/me', async (request) => {
    const agent = (await listAgents(db)).find((a) => a.id === request.principal.agentId);
    return { agent: agent ?? null };
  });
}
