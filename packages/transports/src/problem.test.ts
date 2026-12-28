import { expect, it } from 'vitest';
import { connectionProblem } from './problem';

it.each([
  [{ authenticationFailed: true, message: 'Command failed' }, /refused the username or password/],
  [{ code: 'EAUTH', message: 'Invalid login: 535 secret' }, /refused the username or password/],
  [{ code: 'EDNS', message: 'getaddrinfo ENOTFOUND imap.nope' }, /Cannot find/],
  [{ code: 'ESOCKET', message: 'wrong version number: SSL routines' }, /port and security/],
  [{ code: 'ETIMEDOUT', message: 'Greeting never received' }, /port and security/],
  [{ code: 'DEPTH_ZERO_SELF_SIGNED_CERT', message: 'self-signed certificate' }, /certificate/],
  [{ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED 10.0.0.1:993' }, /Cannot reach/],
  [undefined, /Cannot reach/],
])('explains %o without quoting it', (error, expected) => {
  const { message } = connectionProblem('IMAP', error);
  expect(message).toMatch(expected);
  expect(message).toContain('IMAP');
  expect(message).not.toMatch(/secret|10\.0/);
});
