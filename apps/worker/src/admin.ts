import {
  addWebhook,
  createAgent,
  createApiKey,
  createDb,
  agents,
  findRoleByName,
  listAgents,
  listRoles,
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
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { strings } from '@tilde/shared/strings';

const USAGE = strings.admin.usage;

/** Never taken as an argument, which would leave it in shell history and the process list. */
function password(label: string, variable = 'TILDE_PASSWORD'): Promise<string> {
  const set = process.env[variable];
  if (set) return Promise.resolve(set);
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
    role: { type: 'string' },
    resend: { type: 'boolean' },
    postmark: { type: 'boolean' },
    mailgun: { type: 'string' },
    region: { type: 'string' },
    ses: { type: 'string' },
    prefix: { type: 'string' },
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

async function mailboxSettings(address: string): Promise<MailboxSettings> {
  const { resend, postmark, mailgun, ses, region, prefix } = values;
  if (resend) {
    const apiKey = await password(strings.admin.resendKeyPrompt);
    return { type: 'resend', config: { address, apiKey } };
  }
  if (postmark) {
    const serverToken = await password(strings.admin.postmarkTokenPrompt);
    const webhookSecret = randomBytes(24).toString('base64url');
    return { type: 'postmark', config: { serverToken, webhookSecret } };
  }
  if (mailgun) {
    if (region && region !== 'us' && region !== 'eu') throw new Error(USAGE);
    const apiKey = await password(strings.admin.mailgunKeyPrompt);
    const config = { address, apiKey, domain: mailgun, region: (region ?? 'us') as 'us' | 'eu' };
    return { type: 'mailgun', config };
  }
  if (ses) {
    if (!region || !/^[a-z]{2}(-[a-z]+)+-\d$/.test(region)) throw new Error(USAGE);
    const accessKeyId = await password(strings.admin.sesKeyIdPrompt, 'TILDE_KEY_ID');
    const secretAccessKey = await password(strings.admin.sesSecretPrompt);
    const config = { accessKeyId, secretAccessKey, region, bucket: ses, prefix };
    return { type: 'ses', config };
  }
  return { type: 'smtp-imap', config: await smtpImapSettings(address) };
}

async function run() {
  if (command === 'create-agent' && first && rest[0]) {
    const name = rest.join(' ');
    const role = values.admin ? 'admin' : 'agent';
    const secret = await password(strings.admin.passwordPrompt);
    const agent = await createAgent(db, { email: first, name, password: secret, role });
    console.log(strings.admin.created(role, agent.id));
  } else if (command === 'list-agents') {
    const accounts = await listAgents(db);
    const width = Math.max(...accounts.map(({ role }) => role.name.length));
    for (const { email, name, role, hasAccess } of accounts) {
      console.log(
        `${role.name.padEnd(width)} ${email}  ${name}${hasAccess ? '' : `  ${strings.admin.noAccess}`}`,
      );
    }
  } else if (command === 'list-roles') {
    for (const { name, permissions } of await listRoles(db)) {
      console.log([name, ...permissions.map((p) => `  ${strings.permissions[p].name}`)].join('\n'));
    }
  } else if (command === 'set-role' && first && rest[0]) {
    const role = await findRoleByName(db, rest.join(' '));
    const [agent] = await db.select().from(agents).where(eq(agents.email, first.toLowerCase()));
    if (!agent) throw new Error(strings.errors.noAgentWithEmail(first));
    await setRole(db, agent.id, role.id);
    console.log(strings.admin.roleChanged(first, role.name));
  } else if (command === 'set-password' && first) {
    await setPassword(db, first, await password(strings.admin.newPasswordPrompt));
    console.log(strings.admin.passwordChanged(first));
  } else if (command === 'create-key' && first) {
    if (rest[0] && values.role) throw new Error(strings.admin.roleIsForIntegrations);
    const role = values.role ? (await findRoleByName(db, values.role)).id : undefined;
    let agentId: number | null = null;
    if (rest[0]) {
      const [agent] = await db.select().from(agents).where(eq(agents.email, rest[0].toLowerCase()));
      if (!agent) throw new Error(strings.errors.noAgentWithEmail(rest[0]));
      agentId = agent.id;
    }
    const { id, key } = await createApiKey(db, { name: first, agentId, role });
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
    const settings = await mailboxSettings(address);
    const deps = { db, storage, secretKey: config.secretKey };
    const mailbox = await addMailbox(deps, { address, settings, start: rest[0] as Start });
    console.log(strings.admin.mailboxConnected(mailbox.id));
    if (settings.type === 'postmark') {
      const url = new URL(`${config.publicUrl}/api/inbound/postmark/${mailbox.id}`);
      url.username = 'postmark';
      url.password = settings.config.webhookSecret;
      console.log(strings.admin.postmarkWebhook(url.href));
    }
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
