import { strings } from '@tilde/shared/strings';
import { ConnectionProblem } from './problem';

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export interface TokenAnswer {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
}

/** Trades a grant for tokens. */
export async function requestTokens(
  tokenUrl: string,
  grant: Record<string, string>,
): Promise<TokenAnswer> {
  const response = await fetch(tokenUrl, {
    method: 'POST',
    body: new URLSearchParams(grant),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.ok) return (await response.json()) as TokenAnswer;
  const { error = '' } = (await response.json().catch(() => ({}))) as { error?: string };
  const refused = response.status >= 400 && response.status < 500 && response.status !== 429;
  const problem = new ConnectionProblem(
    refused ? strings.errors.signInExpired : strings.errors.signInUnreachable,
  );
  // Nothing was sent, so a send that needed this is safe to try again unless the grant is dead.
  throw Object.assign(problem, {
    responseCode: refused ? 500 : 400,
    cause: new Error(`${response.status} ${error}`),
  });
}

/**
 * Access tokens for an account someone signed in to, fetched as they run out. Microsoft also
 * hands out a new refresh token now and then, which `onRefreshToken` is given to keep.
 */
export function accessTokens(
  { clientId, clientSecret, refreshToken }: OAuthConfig,
  tokenUrl: string,
  onRefreshToken?: (token: string) => Promise<void>,
) {
  let current: { token: string; until: number } | undefined;
  let refresh = refreshToken;
  return async function accessToken() {
    if (current && Date.now() < current.until) return current.token;
    const answer = await requestTokens(tokenUrl, {
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refresh,
    });
    current = { token: answer.access_token, until: Date.now() + (answer.expires_in - 60) * 1000 };
    if (answer.refresh_token && answer.refresh_token !== refresh) {
      refresh = answer.refresh_token;
      await onRefreshToken?.(refresh).catch((error: Error) =>
        console.error(`Cannot keep a new sign-in token: ${error.name}`),
      );
    }
    return current.token;
  };
}
