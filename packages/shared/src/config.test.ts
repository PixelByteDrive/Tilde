import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

describe('loadConfig', () => {
  it('has local defaults', () => {
    expect(loadConfig({}).apiPort).toBe(3300);
  });

  it('rejects an invalid port', () => {
    expect(() => loadConfig({ API_PORT: 'abc' })).toThrow('API_PORT');
  });
});
