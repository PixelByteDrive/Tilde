import { fileURLToPath } from 'node:url';

/** Defaults match docker-compose.yml, so local development needs no .env file. */
export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const apiPort = Number(env.API_PORT ?? 3300);
  if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) {
    throw new Error('API_PORT must be a port number');
  }
  return {
    apiHost: env.API_HOST ?? '127.0.0.1',
    apiPort,
    secureCookies: env.NODE_ENV === 'production',
    redisUrl: env.REDIS_URL ?? 'redis://127.0.0.1:6380',
    /** Unset until an operator connects a mailbox. */
    secretKey: env.TILDE_SECRET_KEY,
    storageDir: env.STORAGE_DIR ?? fileURLToPath(new URL('../../../data', import.meta.url)),
    databaseUrl: env.DATABASE_URL ?? 'postgres://tilde:tilde@127.0.0.1:5433/tilde',
  };
}
