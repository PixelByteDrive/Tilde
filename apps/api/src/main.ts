import { loadConfig } from '@tilde/shared/config';
import { buildApp } from './app';

const { apiHost, apiPort } = loadConfig();
const app = buildApp({ logger: true });
await app.listen({ host: apiHost, port: apiPort });
