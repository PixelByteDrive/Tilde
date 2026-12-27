import { loadConfig } from '@tilde/shared/config';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';

/** Login rate limits are per client address, so the proxy setting must really take effect. */
async function clientAddress(env: Record<string, string>, remoteAddress: string) {
  const app = Fastify({ trustProxy: loadConfig(env).trustProxy });
  app.get('/', (request) => request.ip);
  const headers = { 'x-forwarded-for': '203.0.113.7' };
  const response = await app.inject({ url: '/', headers, remoteAddress });
  return response.body;
}

describe('TRUST_PROXY', () => {
  it('takes the client address from a proxy on the private network', async () => {
    const env = { TRUST_PROXY: 'uniquelocal' };
    expect(await clientAddress(env, '172.19.0.6')).toBe('203.0.113.7');
  });

  it('ignores the header from anyone else', async () => {
    expect(await clientAddress({}, '172.19.0.6')).toBe('172.19.0.6');
    const env = { TRUST_PROXY: 'uniquelocal' };
    expect(await clientAddress(env, '198.51.100.9')).toBe('198.51.100.9');
  });
});
