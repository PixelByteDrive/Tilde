import { fileURLToPath } from 'node:url';
import { strings } from './locales/en';

/** A bare hostname is taken to mean https, so a link in email still opens. */
function webAddress(value: string): string {
  return (value.includes('://') ? value : `https://${value}`).replace(/\/+$/, '');
}

/** Defaults match docker-compose.yml, so local development needs no .env file. */
export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const apiPort = Number(env.API_PORT ?? 3300);
  if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) {
    throw new Error(strings.errors.badApiPort);
  }
  return {
    /**
     * Addresses of the reverse proxy, whose X-Forwarded-For is then believed. A list of
     * addresses and ranges, or "uniquelocal" for private networks. Not a number of hops,
     * which Fastify ignores.
     */
    trustProxy: env.TRUST_PROXY || (false as const),
    apiHost: env.API_HOST ?? '127.0.0.1',
    apiPort,
    /** Where people open the web app, for links in email. Never taken from a request. */
    publicUrl: webAddress(env.PUBLIC_URL || 'http://localhost:5173'),
    secureCookies: env.NODE_ENV === 'production',
    redisUrl: env.REDIS_URL ?? 'redis://127.0.0.1:6380',
    /** Unset until an operator connects a mailbox. */
    secretKey: env.TILDE_SECRET_KEY,
    storageDir: env.STORAGE_DIR ?? fileURLToPath(new URL('../../../data', import.meta.url)),
    databaseUrl: env.DATABASE_URL ?? 'postgres://tilde:tilde@127.0.0.1:5433/tilde',
  };
}
