import { expect, it } from 'vitest';
import { sendOutcome } from './send-error';

it('only retries what certainly was not delivered', () => {
  expect(sendOutcome({ responseCode: 451 })).toBe('retry');
  expect(sendOutcome({ responseCode: 550 })).toBe('permanent');
  expect(sendOutcome({ code: 'EAUTH' })).toBe('permanent');
  expect(sendOutcome({ code: 'ESOCKET', message: 'connect ECONNREFUSED 1.2.3.4' })).toBe('retry');
  expect(sendOutcome({ code: 'ETIMEDOUT', message: 'Greeting never received' })).toBe('retry');
  expect(sendOutcome({ code: 'ETIMEDOUT', message: 'Timeout' })).toBe('unknown');
  expect(sendOutcome({ code: 'ECONNECTION', message: 'Connection closed unexpectedly' })).toBe(
    'unknown',
  );
  expect(sendOutcome(new Error('boom'))).toBe('unknown');
});
