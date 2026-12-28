import { createDb } from '@tilde/db';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage } from '@tilde/storage';
import { Redis } from 'ioredis';
import { buildApp } from './app';

const config = loadConfig();
const app = await buildApp(
  {
    db: createDb(config.databaseUrl),
    storage: diskStorage(config.storageDir),
    redis: new Redis(config.redisUrl),
    secretKey: config.secretKey,
    secureCookies: config.secureCookies,
    publicUrl: config.publicUrl,
  },
  { logger: true, trustProxy: config.trustProxy },
);
await app.listen({ host: config.apiHost, port: config.apiPort });
