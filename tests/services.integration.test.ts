import { connect } from 'node:net';
import { expect, it } from 'vitest';

/** Resolves with the first bytes a server sends after connecting. */
function greeting(port: number, send?: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.setTimeout(5000, () => socket.destroy(new Error(`No reply on port ${port}`)));
    socket.on('error', reject);
    if (send) socket.write(send);
    socket.once('data', (data) => {
      resolve(data.toString());
      socket.destroy();
    });
  });
}

it('Postgres answers', async () => {
  // SSLRequest packet: Postgres replies with a single S or N.
  const sslRequest = Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]);
  await expect(greeting(5433, sslRequest)).resolves.toMatch(/^[SN]$/);
});

it.each([
  ['Mailpit SMTP', 1026, /^220 /],
  ['GreenMail SMTP', 3025, /^220 /],
  ['GreenMail IMAP', 3143, /^\* OK/],
])('%s answers', async (_name, port, expected) => {
  await expect(greeting(port)).resolves.toMatch(expected);
});
