import {
  addWebhook,
  createAgent,
  createApiKey,
  createDb,
  agents,
  listAgents,
  retryDeadDeliveries,
  revokeApiKey,
  setPassword,
  setRole,
} from '@tilde/db';
import { addMailbox, type MailboxSettings, type Start } from '@tilde/mailboxes';
import { loadConfig } from '@tilde/shared/config';
import { diskStorage } from '@tilde/storage';
import type { ServerConfig, SmtpImapConfig } from '@tilde/transports';
import { eq } from 'drizzle-orm';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { strings } from '@tilde/shared/strings';

const USAGE = strings.admin.usage;

/** Never taken as an argument, which would leave it in shell history and the process list. */
function password(label: string): Promise<string> {
  if (process.env.TILDE_PASSWORD) return Promise.resolve(process.env.TILDE_PASSWORD);
  const reader = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    // readline clears the line when it prompts, so the label has to be its prompt.
    reader.question(`${label}: `, (answer) => {
      reader.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    // Only now: stop readline from echoing what is typed.
    (reader as unknown as { _writeToOutput: () => void })._writeToOutput = () => {};
  });
}

function server(value: string | undefined, security: ServerConfig['security']) {
  const [host, port] = value?.split(':') ?? [];
  if (!host || !Number(port)) throw new Error(USAGE);
  // Without encryption the password would cross the network in clear text.
  if (security === 'none' && !['localhost', '127.0.0.1'].includes(host)) {
    throw new Error(strings.admin.unencryptedRemote);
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
  const auth = {
    user: values.user ?? address,
    password: await password(strings.admin.mailboxPasswordPrompt),
  };
  return { imap: { ...imap, auth }, smtp: { ...smtp, auth } };
}

async function run() {
  if (command === 'create-agent' && first && rest[0]) {
    const name = rest.join(' ');
    const role = values.admin ? 'admin' : 'agent';
    const secret = await password(strings.admin.passwordPrompt);
    const agent = await createAgent(db, { email: first, name, password: secret, role });
    console.log(strings.admin.created(role, agent.id));
  } else if (command === 'list-agents') {
    for (const { email, name, role, hasAccess } of await listAgents(db)) {
      console.log(
        `${role.padEnd(6)} ${email}  ${name}${hasAccess ? '' : `  ${strings.admin.noAccess}`}`,
      );
    }
  } else if (command === 'set-role' && first && (rest[0] === 'admin' || rest[0] === 'agent')) {
    const [agent] = await db.select().from(agents).where(eq(agents.email, first.toLowerCase()));
    if (!agent) throw new Error(strings.errors.noAgentWithEmail(first));
    await setRole(db, agent.id, rest[0]);
    console.log(
      rest[0] === 'admin' ? strings.admin.nowAdmin(first) : strings.admin.nowAgent(first),
    );
  } else if (command === 'set-password' && first) {
    await setPassword(db, first, await password(strings.admin.newPasswordPrompt));
    console.log(strings.admin.passwordChanged(first));
  } else if (command === 'create-key' && first) {
    let agentId: number | null = null;
    if (rest[0]) {
      const [agent] = await db.select().from(agents).where(eq(agents.email, rest[0].toLowerCase()));
      if (!agent) throw new Error(strings.errors.noAgentWithEmail(rest[0]));
      agentId = agent.id;
    }
    const { id, key } = await createApiKey(db, { name: first, agentId });
    console.log(strings.admin.keyCreated(id, key));
  } else if (command === 'revoke-key' && Number(first)) {
    await revokeApiKey(db, Number(first));
    console.log(strings.admin.revoked);
  } else if (command === 'add-webhook' && first) {
    const { id, secret } = await addWebhook(db, config.secretKey, { url: first, eventTypes: rest });
    console.log(strings.admin.webhookCreated(id, secret));
  } else if (command === 'retry-webhooks') {
    console.log(strings.admin.requeued(await retryDeadDeliveries(db)));
  } else if (command === 'add-mailbox' && first && ['fresh', 'import'].includes(rest[0] ?? '')) {
    if (!config.secretKey) throw new Error(strings.admin.setSecretKey);
    const address = first.toLowerCase();
    const settings: MailboxSettings = values.resend
      ? {
          type: 'resend',
          config: { address, apiKey: await password(strings.admin.resendKeyPrompt) },
        }
      : { type: 'smtp-imap', config: await smtpImapSettings(address) };
    const deps = { db, storage, secretKey: config.secretKey };
    const mailbox = await addMailbox(deps, { address, settings, start: rest[0] as Start });
    console.log(strings.admin.mailboxConnected(mailbox.id));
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
