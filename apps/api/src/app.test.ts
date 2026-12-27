import { expect, it } from 'vitest';
import { buildApp } from './app';

it('reports health', async () => {
  const response = await buildApp().inject('/health');
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});
