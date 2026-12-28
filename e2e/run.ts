/**
 * Runs the Playwright tests against a real API, worker and web app on a throwaway database.
 * Needs `bun run services`.
 */
import { createAgent, createDb, mailboxes, migrateDb } from '@tilde/db';
import { loadConfig } from '@tilde/shared/config';
import { connectMailbox, saveCredentials } from '@tilde/mailboxes';
import { diskStorage } from '@tilde/storage';
import { smtpImapTransport } from '@tilde/transports';
import { sql } from 'drizzle-orm';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import nodemailer from 'nodemailer';

const name = `tilde_e2e_${Date.now()}`;
const url = new URL(loadConfig().databaseUrl);
const admin = createDb(url.href);
// One run at a time on this machine, whichever checkout it is from: they share ports and mail
// servers. Postgres lets go of the lock if this process dies.
const turn = await admin.$client.reserve();
const [free] = await turn`select pg_try_advisory_lock(hashtext('tilde-e2e')) as ok`;
if (!free!.ok) {
  console.log('Waiting for another run of these tests to finish…');
  await turn`select pg_advisory_lock(hashtext('tilde-e2e'))`;
}
// A checkout from before there was a lock may still be running them. Its servers would answer in
// place of ours.
const answers = (port: number) =>
  fetch(`http://localhost:${port}`).then(
    () => true,
    () => false,
  );
while ((await answers(5199)) || (await answers(3399))) await Bun.sleep(1000);
await admin.execute(sql.raw(`create database ${name}`));
url.pathname = name;
const storageDir = await mkdtemp(join(tmpdir(), 'tilde-e2e-'));
const env = {
  ...process.env,
  DATABASE_URL: url.href,
  // Its own Redis database, so a running dev worker cannot take these jobs.
  REDIS_URL: 'redis://127.0.0.1:6380/1',
  STORAGE_DIR: storageDir,
  TILDE_SECRET_KEY: 'end-to-end-secret-that-is-long-enough',
  API_PORT: '3399',
  PUBLIC_URL: 'http://localhost:5199',
};

const db = createDb(url.href);
const servers: ReturnType<typeof Bun.spawn>[] = [];
let code: number;
try {
  await migrateDb(db);
  const password = 'correct horse battery';
  await createAgent(db, { email: 'ann@example.com', name: 'Ann', password, role: 'admin' });
  await createAgent(db, { email: 'bob@example.com', name: 'Bob', password });

  const address = `${name}@example.com`;
  const storage = diskStorage(storageDir);
  const local = { host: '127.0.0.1', security: 'none' as const };
  const settings = {
    imap: { ...local, port: 3143, auth: { user: address, password: 'x' } },
    smtp: { ...local, port: 1026 },
    pollIntervalMs: 2000,
  };
  const credentialsRef = await saveCredentials(storage, env.TILDE_SECRET_KEY, settings);
  const [mailbox] = await db
    .insert(mailboxes)
    .values({ address, transportType: 'smtp-imap', credentialsRef })
    .returning();
  await smtpImapTransport(settings).verify();
  await connectMailbox({ db, storage, secretKey: env.TILDE_SECRET_KEY }, mailbox!.id, 'fresh');

  const smtp = nodemailer.createTransport({ host: '127.0.0.1', port: 3025, ignoreTLS: true });
  await smtp.sendMail({
    from: 'Priya Nair <priya@example.org>',
    to: address,
    subject: 'Cannot reset my password',
    text: 'The reset link does nothing.',
  });
  await smtp.sendMail({
    from: 'Mallory <mallory@example.net>',
    to: address,
    subject: 'Hostile formatting',
    html:
      '<p>Hello <b>there</b></p>' +
      '<p>A long line of the story.</p>'.repeat(12) +
      '<script>parent.document.title="owned"</script><img src="x" onerror="parent.document.title=\'owned\'">',
  });
  smtp.close();

  const start = (cwd: string, cmd: string[]) =>
    servers.push(Bun.spawn(cmd, { cwd, env, stdout: 'ignore', stderr: 'inherit' }));
  start('apps/api', ['bun', 'src/main.ts']);
  start('apps/worker', ['bun', 'src/main.ts']);
  start('apps/web', ['bun', '--bun', 'vite', '--port', '5199', '--strictPort']);
  // Through the web app, so that both it and the API are up.
  const ready = () =>
    fetch('http://localhost:5199/api/health').then(
      (r) => r.ok,
      () => false,
    );
  for (let tries = 0; !(await ready()); tries++) {
    if (tries === 120) throw new Error('The API or the web app did not start');
    await Bun.sleep(500);
  }

  const tests = Bun.spawn(['bun', '--bun', 'playwright', 'test', ...process.argv.slice(2)], {
    env: { ...env, E2E_MAILBOX: address },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  code = await tests.exited;
} finally {
  for (const server of servers) server.kill();
  await Promise.all(servers.map((server) => server.exited));
  await db.$client.end();
  await admin.execute(sql.raw(`drop database if exists ${name} with (force)`));
  turn.release();
  await admin.$client.end();
  await rm(storageDir, { recursive: true, force: true });
}
process.exit(code);
