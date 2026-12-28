import {
  addWebhook,
  createAgent,
  createApiKey,
  createDb,
  agents,
  mailboxes,
  retryDeadDeliveries,
  revokeApiKey,
  setPassword,
  setRole,
} from '@tilde/db';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage } from '@tilde/storage';
import {
  resendTransport,
  type ServerConfig,
  smtpImapTransport,
  type SmtpImapConfig,
} from '@tilde/transports';
import { eq } from 'drizzle-orm';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { connectMailbox } from './ingest';
import { saveCredentials } from './mailbox';

const USAGE = `bun run admin <command>
  create-agent <email> <name> [--admin]
  set-role <email> <admin|agent>
  set-password <email>                 also signs them out
  create-key <name> [agent email]      no email makes an integration key
  revoke-key <id>
  add-webhook <url> [event type ...]
  retry-webhooks
  add-mailbox <address> <fresh|import> --imap host:port --smtp host:port
              [--user name] [--security tls|starttls]
  add-mailbox <address> <fresh|import> --resend
Passwords and API keys are asked for, or read from TILDE_PASSWORD.`;

/** Never taken as an argument, which would leave it in shell history and the process list. */
function password(label: string): Promise<string> {
  if (process.env.TILDE_PASSWORD) return Promise.resolve(process.env.TILDE_PASSWORD);
  const reader = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  process.stdout.write(`${label}: `);
  // Stop readline from echoing what is typed.
  (reader as unknown as { _writeToOutput: () => void })._writeToOutput = () => {};
  return new Promise((resolve) =>
    reader.question('', (answer) => {
      reader.close();
      process.stdout.write('\n');
      resolve(answer);
    }),
  );
}

function server(value: string | undefined, security: ServerConfig['security']) {
  const [host, port] = value?.split(':') ?? [];
  if (!host || !Number(port)) throw new Error(USAGE);
  // Without encryption the password would cross the network in clear text.
  if (security === 'none' && !['localhost', '127.0.0.1'].includes(host)) {
    throw new Error('--security none is only for a mail server on this machine');
  }
  return { host, port: Number(port), security };
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    imap: { type: 'string' },
    smtp: { type: 'string' },
    user: { type: 'string' },
    security: { type: 'string', default: 'tls' },
    admin: { type: 'boolean' },
    resend: { type: 'boolean' },
  },
});
const [command, first, ...rest] = positionals;
const config = loadConfig();
const db = createDb(config.databaseUrl);
const storage = diskStorage(config.storageDir);

async function smtpImapSettings(address: string): Promise<SmtpImapConfig> {
  const security = values.security as ServerConfig['security'];
  if (!['tls', 'starttls', 'none'].includes(security)) throw new Error(USAGE);
  const imap = server(values.imap, security);
  const smtp = server(values.smtp, security);
  const auth = { user: values.user ?? address, password: await password('Mailbox password') };
  return { imap: { ...imap, auth }, smtp: { ...smtp, auth } };
}

async function run() {
  if (command === 'create-agent' && first && rest[0]) {
    const name = rest.join(' ');
    const role = values.admin ? 'admin' : 'agent';
    const secret = await password('Password');
    const agent = await createAgent(db, { email: first, name, password: secret, role });
    console.log(`Created ${role} ${agent.id}`);
  } else if (command === 'set-role' && first && (rest[0] === 'admin' || rest[0] === 'agent')) {
    const [agent] = await db.select().from(agents).where(eq(agents.email, first.toLowerCase()));
    if (!agent) throw new Error(`No agent with email ${first}`);
    await setRole(db, agent.id, rest[0]);
    console.log(`${first} is now ${rest[0] === 'admin' ? 'an admin' : 'an agent'}`);
  } else if (command === 'set-password' && first) {
    await setPassword(db, first, await password('New password'));
    console.log(`Password changed for ${first}. They are signed out everywhere.`);
  } else if (command === 'create-key' && first) {
    let agentId: number | null = null;
    if (rest[0]) {
      const [agent] = await db.select().from(agents).where(eq(agents.email, rest[0].toLowerCase()));
      if (!agent) throw new Error(`No agent with email ${rest[0]}`);
      agentId = agent.id;
    }
    const { id, key } = await createApiKey(db, { name: first, agentId });
    console.log(`Key ${id}, shown only now:\n${key}`);
  } else if (command === 'revoke-key' && Number(first)) {
    await revokeApiKey(db, Number(first));
    console.log('Revoked');
  } else if (command === 'add-webhook' && first) {
    const { id, secret } = await addWebhook(db, config.secretKey, { url: first, eventTypes: rest });
    console.log(`Webhook ${id}. Signing secret, shown only now:\n${secret}`);
  } else if (command === 'retry-webhooks') {
    console.log(`Queued ${await retryDeadDeliveries(db)} again`);
  } else if (command === 'add-mailbox' && first && ['fresh', 'import'].includes(rest[0] ?? '')) {
    if (!config.secretKey) throw new Error('Set TILDE_SECRET_KEY first');
    const address = first.toLowerCase();
    let settings;
    if (values.resend) {
      settings = { address, apiKey: await password('Resend API key') };
      await resendTransport(settings).verify();
    } else {
      settings = await smtpImapSettings(address);
      await smtpImapTransport(settings).verify();
    }
    const credentialsRef = await saveCredentials(storage, config.secretKey, settings);
    const [mailbox] = await db
      .insert(mailboxes)
      .values({ address, transportType: values.resend ? 'resend' : 'smtp-imap', credentialsRef })
      .returning();
    const deps = { db, storage, secretKey: config.secretKey };
    await connectMailbox(deps, mailbox!.id, rest[0] as 'fresh' | 'import');
    console.log(
      `Mailbox ${mailbox!.id} connected. The running worker picks it up within a minute.`,
    );
  } else {
    throw new Error(USAGE);
  }
}

try {
  await run();
} catch (error) {
  // Database errors quote their parameters, so show only the underlying cause.
  const { message } = ((error as Error).cause ?? error) as Error;
  console.error(message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
