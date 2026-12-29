import { Rejected } from '@tilde/core';
import { type MailboxSettings, signInMailbox } from '@tilde/mailboxes';
import { decrypt, encrypt } from '@tilde/storage';
import {
  GMAIL_SCOPES,
  GOOGLE_AUTH_URL,
  GOOGLE_TOKEN_URL,
  MICROSOFT_SCOPES,
  microsoftLogin,
  request as fetchFrom,
  requestTokens,
} from '@tilde/transports';
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { strings } from '@tilde/shared/strings';
import { type Deps, withinLimit } from './http';
import { common, secret } from './mailboxes';

/** Where Microsoft and Google are. Tests stand in for them. */
export interface Providers {
  microsoft?: { authUrl: string; tokenUrl: string; apiUrl: string };
  gmail?: { authUrl: string; tokenUrl: string; apiUrl: string };
}

/** Holds the browser that started a sign-in to it, so that nobody can finish one for another. */
const COOKIE = 'tilde_oauth';
const MINUTES = 10;

const signIn = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('microsoft'),
    ...common,
    clientId: secret,
    clientSecret: secret,
    tenant: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9.-]{1,100}$/, strings.errors.badTenant)
      .optional(),
  }),
  z.object({ type: z.literal('gmail'), ...common, clientId: secret, clientSecret: secret }),
]);
type SignIn = z.infer<typeof signIn>;

const answer = z.object({
  code: z.string().max(5000).optional(),
  state: z.string().max(100).default(''),
});
const provider = z.object({ provider: z.enum(['microsoft', 'gmail']) });

/** Why a sign-in failed, as the web app knows it. */
export type SignInProblem = 'denied' | 'expired' | 'account' | 'connected' | 'failed';

export function oauthRoutes(app: FastifyInstance, deps: Deps) {
  const { db, redis, storage, secretKey, publicUrl, secureCookies, providers = {} } = deps;
  const redirectUri = (type: SignIn['type']) => `${publicUrl}/api/oauth/${type}/callback`;
  const microsoft = (tenant?: string) =>
    providers.microsoft ?? {
      authUrl: `${microsoftLogin(tenant)}/authorize`,
      tokenUrl: `${microsoftLogin(tenant)}/token`,
      apiUrl: 'https://graph.microsoft.com/v1.0',
    };
  const gmail = () =>
    providers.gmail ?? {
      authUrl: GOOGLE_AUTH_URL,
      tokenUrl: GOOGLE_TOKEN_URL,
      apiUrl: 'https://gmail.googleapis.com',
    };
  // Lax, because the answer arrives as a visit from the provider's site.
  const cookie = {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: !!secureCookies,
  } as const;

  app.post(
    '/mailboxes/sign-in',
    { config: { access: 'admin' }, schema: { body: signIn } },
    async (request, reply) => {
      const body = request.body as SignIn;
      if (!secretKey) throw new Rejected(strings.errors.setSecretKey);
      const state = randomBytes(24).toString('base64url');
      // It holds the app's secret, so it waits encrypted.
      const pending = encrypt(Buffer.from(JSON.stringify(body)), secretKey).toString('base64');
      await redis.set(`oauth:${state}`, pending, 'EX', MINUTES * 60);

      const url = new URL(
        body.type === 'microsoft' ? microsoft(body.tenant).authUrl : gmail().authUrl,
      );
      url.search = new URLSearchParams({
        response_type: 'code',
        client_id: body.clientId,
        redirect_uri: redirectUri(body.type),
        state,
        login_hint: body.address,
        ...(body.type === 'microsoft'
          ? { scope: MICROSOFT_SCOPES, prompt: 'select_account' }
          : // Without both, Google gives no token that lasts.
            { scope: GMAIL_SCOPES, access_type: 'offline', prompt: 'consent' }),
      }).toString();
      return reply
        .setCookie(COOKIE, state, { ...cookie, maxAge: MINUTES * 60 })
        .send({ url: url.href });
    },
  );

  /** The settings to keep for whoever just signed in. */
  async function settingsFor(input: SignIn, code: string) {
    const { tokenUrl, apiUrl } = input.type === 'microsoft' ? microsoft(input.tenant) : gmail();
    const { clientId, clientSecret } = input;
    const tokens = await requestTokens(tokenUrl, {
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri(input.type),
      code,
    });
    if (!tokens.refresh_token) return 'failed' as const;
    const read = async <T>(path: string) => {
      const headers = { Authorization: `Bearer ${tokens.access_token}` };
      return (await (await fetchFrom('Sign-in', `${apiUrl}${path}`, { headers })).json()) as T;
    };
    const address = input.address.toLowerCase();
    const same = (other: string | null | undefined) => other?.toLowerCase() === address;
    const base = { clientId, clientSecret, refreshToken: tokens.refresh_token };
    const tokenSavedAt = Date.now();

    if (input.type === 'gmail') {
      const me = await read<{ emailAddress: string }>('/gmail/v1/users/me/profile');
      if (!same(me.emailAddress)) return 'account' as const;
      const config = { ...base, ...(providers.gmail && { apiUrl, tokenUrl }), tokenSavedAt };
      return { type: 'gmail', config } satisfies MailboxSettings;
    }
    const me = await read<{ mail: string | null; userPrincipalName: string }>('/me');
    const config = {
      ...base,
      address,
      tenant: input.tenant,
      // Someone signed in to reach a mailbox shared with them.
      shared: !same(me.mail) && !same(me.userPrincipalName),
      ...(providers.microsoft && { apiUrl, tokenUrl }),
      tokenSavedAt,
    };
    return { type: 'microsoft', config } satisfies MailboxSettings;
  }

  app.get(
    '/oauth/:provider/callback',
    { config: { public: true }, schema: { params: provider, querystring: answer } },
    async (request, reply) => {
      if (!(await withinLimit(redis, reply, `oauth:${request.ip}`, 30))) return reply;
      const { provider: type } = request.params as z.infer<typeof provider>;
      const { code, state } = request.query as z.infer<typeof answer>;
      const settingsPage = `${publicUrl}/#settings/integrations`;
      const problem = (why: SignInProblem) => reply.redirect(`${settingsPage}/problem-${why}`);
      reply.clearCookie(COOKIE, cookie);
      if (!state || request.cookies[COOKIE] !== state) return problem('expired');
      // Taken as it is read, so that an answer works once.
      const pending = await redis.getdel(`oauth:${state}`);
      if (!pending) return problem('expired');
      const input = JSON.parse(
        decrypt(Buffer.from(pending, 'base64'), secretKey).toString(),
      ) as SignIn;
      if (input.type !== type || !code) return problem('denied');

      try {
        const settings = await settingsFor(input, code);
        if (typeof settings === 'string') return problem(settings);
        const { address, start } = input;
        await signInMailbox({ db, storage, secretKey }, { address, settings, start });
      } catch (error) {
        request.log.warn({ type, reason: (error as Error).message }, 'Sign-in failed');
        const taken =
          error instanceof Rejected &&
          error.message === strings.errors.alreadyConnected(input.address.toLowerCase());
        return problem(taken ? 'connected' : 'failed');
      }
      return reply.redirect(`${settingsPage}/connected`);
    },
  );
}
