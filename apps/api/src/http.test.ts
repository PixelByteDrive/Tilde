import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { requireAccessRules } from './http';

it('does not take a route that changes something without saying who may use it', () => {
  const app = Fastify();
  requireAccessRules(app);
  app.get('/reads', () => 'ok');
  app.post('/says', { config: { access: 'admin' } }, () => 'ok');
  app.post('/public', { config: { public: true } }, () => 'ok');
  expect(() => app.post('/forgot', () => 'ok')).toThrow('POST /forgot');
  expect(() =>
    app.route({ method: ['GET', 'DELETE'], url: '/both', handler: () => 'ok' }),
  ).toThrow();
});
