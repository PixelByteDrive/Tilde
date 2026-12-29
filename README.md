# Tilde

An intuitive and easily configurable online support client for average FOSS-first organization.

Tilde is a self-hosted helpdesk for teams that answer support email together. Customers keep writing
to `support@yourdomain.org`; your team gets a shared inbox where every conversation is a ticket with
an owner, a state and a history. It runs on one server with Docker Compose, keeps your customers'
mail on hardware you control, and is free software under the GPL.

Connect any mailbox that offers IMAP and SMTP, or a domain that receives through
[Resend](https://resend.com). For developers there is a REST API with an OpenAPI spec, signed
webhooks, and a TypeScript codebase from the database to the browser.

**[Features](#features)** · **[Install](#install)** · **[Manage](#manage-your-install)** ·
**[API](#api-and-webhooks)** · **[Develop](#development)** · **[Docs](#documentation)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/inbox-dark.png">
  <img alt="The Tilde inbox: tickets grouped on the left, a conversation with an internal note and the reply box in the middle, customer details on the right" src="docs/images/inbox-light.png">
</picture>

## Features

### A shared inbox that shows who has what

- Tickets are grouped into Unclaimed, My tickets, Other tickets, Snoozed, Resolved, Spam and Trash,
  and each shows whether it is new, answered by the customer or waiting on them.
- Assign one person or several, snooze, resolve, merge and split. Internal notes stay with the team.
- Select many tickets to assign, snooze, resolve, tag or bin them at once, with **Undo**.
- Each person has their own unread markers, browser notifications and keyboard shortcuts
  (`j`/`k` to move, `r` to reply, `e` to resolve, `?` for the rest).

### Writing to customers

- Rich text, attachments up to 25 MB per message, per-person signatures, To, Cc and Bcc.
- Drafts are saved on the server, so they survive a reload and follow you to another device.
- Forward a message or a whole conversation. Internal notes and Bcc recipients are never included.
- Start new conversations, or reply and snooze in one step.

### Automation and finding things

- **Macros** run a set of steps in one click. **Rules** tag, assign, answer, snooze or resolve
  tickets as mail arrives or a ticket changes, with safeguards against reply loops.
- **Filtering** by blocklist or allowlist for each mailbox. Mail kept out is held, not deleted.
- Full-text search over subjects, messages, notes and people, with `"exact phrases"`, `-exclusions`
  and `or`.
- Save filters as **views**, private or shared with the team.

### Email handled carefully

- Threading follows mail headers and signed reply addresses. A matching subject alone never merges
  two conversations, and ambiguous mail is flagged for you to check.
- Your mailbox is read without marking, moving or deleting anything. Replies written in another mail
  app appear on their tickets through the Sent folder.
- Import your existing history, or start fresh. Imported mail never triggers rules or auto-replies.
- A failed send is never silently repeated if the mail server may already have taken it.

### Access and security

- **Roles** control who may reply, write notes, assign, resolve, merge and more. A developer can
  read tickets and add notes without being able to answer a customer.
- Admins never see or set passwords. New accounts and resets get a one-time link by email.
- Incoming HTML is reduced to an allowlist and shown in a sandboxed frame: no scripts, no remote
  content, no tracking pixels.
- Mailbox passwords are encrypted at rest, and only the web server's ports are exposed.

## Get started

You need:

| Requirement   | Details                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| A server      | Linux on amd64 or arm64, with `curl`, Docker and the Docker Compose plugin       |
| A domain name | Pointing at the server, with ports 80 and 443 open. HTTPS is set up for you      |
| A mailbox     | IMAP and SMTP with a password or app password, or a domain receiving via Resend |

> [!IMPORTANT]
> Gmail and Microsoft 365 accounts that only allow OAuth sign-in cannot be connected yet.

To only try it out on your own machine, answer `localhost` when asked for a domain. Your browser
will warn about the self-signed certificate.

## Install

```sh
curl -fsSL https://github.com/PixelByteDrive/Tilde/releases/latest/download/install.sh | sh
```

The installer asks for your domain, generates the secrets, starts Tilde, creates your admin account
and connects your support mailbox (or leaves that for later). Everything goes in a `tilde` folder
where you ran it. Prefer to read a script before running it? Download it, then run `sh install.sh`.

Then:

1. **Copy `tilde/deploy/.env` somewhere safe, off the server.** Without its `TILDE_SECRET_KEY`, a
   restored backup cannot read your mailbox passwords.
2. Set up SPF, DKIM and DMARC so replies don't land in spam: see
   [deliverability](docs/deliverability.md).
3. Sign in at `https://your-domain` and add your team under **Settings → Accounts**.

## Manage your install

The installer adds a `tilde` command. Run it on the server for a menu, or name what you want:

| Command                        | What it does                                     |
| ------------------------------ | ------------------------------------------------ |
| `tilde status`                 | Show the version and what is running             |
| `tilde logs [service]`         | Follow the logs                                  |
| `tilde upgrade`                | Back up, then move to the newest release         |
| `tilde backup [folder]`        | Back up the database and files, safe while live  |
| `tilde accounts`               | List who can sign in                             |
| `tilde add-account [--admin]`  | Add an agent or an admin                         |
| `tilde reset-password [email]` | Set a new password and sign them out everywhere  |
| `tilde role [email] [role]`    | Change someone's role                            |

Mailboxes, accounts, roles, rules and macros can also be managed in the web app under **Settings**.

**Upgrading.** Read the [changelog](CHANGELOG.md), then run `tilde upgrade`. Migrations only go
forward, so going back means restoring the backup taken before the upgrade.

**Nightly backups.** Add a line like this with `crontab -e`, using the path of your `tilde` folder,
and copy the results off the server:

```
15 3 * * * cd /srv/tilde && deploy/backup.sh /var/backups/tilde
```

**Restoring.** This replaces everything the install currently holds:

```sh
deploy/restore.sh /var/backups/tilde/20270101T031500Z --yes
```

[Self-hosting](docs/self-hosting.md) covers restoring onto a new server, extra hostnames, more
mailboxes, Resend webhooks and running behind your own reverse proxy.

## API and webhooks

Everything the web app does with tickets goes through a REST API, described at `/openapi.json` and,
on an installed server, reached under `/api`. In the `tilde` folder, create a key:

```sh
docker compose -f deploy/docker-compose.yml exec api bun apps/worker/src/admin.ts create-key my-bot
```

```sh
curl -H "Authorization: Bearer $KEY" https://your-domain/api/conversations
```

Keys are rate limited and held to the same role permissions as people. Webhooks are signed with
HMAC-SHA256, retried with backoff, and carry an event ID so you can drop duplicates. See the
[API](docs/api.md) and [webhooks](docs/webhooks.md) guides.

## Development

Requires [Bun](https://bun.sh) 1.5+ and Docker.

```sh
git clone https://github.com/PixelByteDrive/Tilde.git
cd Tilde
bun install
bun run dev
```

`bun run dev` starts Postgres, Redis, Mailpit and GreenMail, applies migrations, then runs the API,
worker and web app.

| Service       | Address                      |
| ------------- | ---------------------------- |
| Web           | http://localhost:5173        |
| API health    | http://127.0.0.1:3300/health |
| Mailpit inbox | http://127.0.0.1:8026        |
| Postgres      | 127.0.0.1:5433               |
| Redis         | 127.0.0.1:6380               |
| GreenMail     | SMTP 3025, IMAP 3143         |

To fetch and send mail, copy `.env.example` to `.env` and set `TILDE_SECRET_KEY`
(`openssl rand -hex 32`). Then, with `bun run dev` running:

```sh
bun run admin create-agent you@example.org "Your Name" --admin
bun run admin add-mailbox support@example.org fresh --imap imap.example.org:993 --smtp smtp.example.org:465
```

### Checks

```sh
bun run lint
bun run format:check
bun run typecheck
bun run test
bun run test:integration   # needs `bun run services`
bun run test:e2e           # needs `bun run services`
```

Before the first end-to-end run, install the browser with `bunx --bun playwright install chromium`.
Use `bun run test`, not `bun test`, which starts Bun's own test runner instead of Vitest.

### How it is built

TypeScript on [Bun](https://bun.sh): Fastify, PostgreSQL with Drizzle, BullMQ on Redis, and a React
app built with Vite, TanStack Query and shadcn/ui.

| Path                  | Contents                                           |
| --------------------- | -------------------------------------------------- |
| `apps/api`            | HTTP API and authentication                        |
| `apps/worker`         | Incoming mail, sending, rules, webhooks, admin CLI |
| `apps/web`            | The web app                                        |
| `packages/core`       | Domain types and the status machine                |
| `packages/threading`  | Which conversation an email belongs to             |
| `packages/rules`      | Rule evaluation and actions                        |
| `packages/transports` | SMTP/IMAP and Resend adapters                      |
| `packages/db`         | Schema, migrations and repositories                |

## Documentation

| Guide                                    | About                                         |
| ---------------------------------------- | --------------------------------------------- |
| [Self-hosting](docs/self-hosting.md)     | Install, upgrade, back up and restore         |
| [Deliverability](docs/deliverability.md) | SPF, DKIM, DMARC and warming up               |
| [Web app](docs/web.md)                   | Using the inbox, shortcuts and settings       |
| [Rules and macros](docs/rules.md)        | Triggers, conditions and actions              |
| [Filtering](docs/filtering.md)           | Blocklists, allowlists and held mail          |
| [Views and search](docs/views.md)        | Saved filters and search syntax               |
| [API](docs/api.md)                       | Authentication, roles and endpoints           |
| [Webhooks](docs/webhooks.md)             | Payloads, signatures and retries              |
| [Threading](docs/threading.md)           | How mail is matched to tickets                |
| [Roadmap](PLAN.md)                       | What is planned                               |

## Status

Tilde is in early development, before 1.0: a minor release may need action from whoever runs it,
and the [changelog](CHANGELOG.md) says what. OAuth sign-in for Gmail and Microsoft 365 and more mail
services are on the [roadmap](PLAN.md). Live chat, SMS and social channels are not planned for now.

## License

[GPL-3.0-or-later](LICENSE).
