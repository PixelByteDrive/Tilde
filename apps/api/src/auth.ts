import { listAgents, login, logout, requestPasswordReset, resetPassword } from '@tilde/db';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { strings } from '@tilde/shared/strings';
import { sendPasswordLink } from './account-mail';
import { type Deps, password, withinLimit } from './http';

export const SESSION_COOKIE = 'tilde_session';

const credentials = z.object({ email: z.email().max(320), password: z.string().min(1).max(200) });
const forgotten = z.object({ email: z.email().max(320) });
const choice = z.object({ token: z.string().min(1).max(100), password });

export function authRoutes(app: FastifyInstance, deps: Deps) {
  const { db, redis, secureCookies } = deps;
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

  app.post(
    '/auth/forgot-password',
    { config: { public: true }, schema: { body: forgotten } },
    async (request, reply) => {
      const { email } = request.body as z.infer<typeof forgotten>;
      if (!(await withinLimit(redis, reply, `forgot-ip:${request.ip}`, 10))) return reply;
      // Not waited for, so the answer says nothing about whether the account exists.
      void requestPasswordReset(db, email)
        .then((agent) => agent && sendPasswordLink(deps, agent, agent.token, 'reset'))
        .catch((error: Error) =>
          request.log.warn({ name: error.name }, 'Cannot send a reset link'),
        );
      return reply.code(204).send();
    },
  );

  app.post(
    '/auth/reset-password',
    { config: { public: true }, schema: { body: choice } },
    async (request, reply) => {
      const { token, password } = request.body as z.infer<typeof choice>;
      if (!(await withinLimit(redis, reply, `reset-ip:${request.ip}`, 30))) return reply;
      await resetPassword(db, token, password);
      return reply.code(204).send();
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
