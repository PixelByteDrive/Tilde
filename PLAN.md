# Tilde: build plan

## Goal

A self-hosted, open-source customer support helpdesk. Shared inbox, threaded email conversations,
internal notes, assignment, macros, rules, views, and a REST API and webhooks. Mail is pluggable:
SMTP/IMAP first, then mail services such as Resend, and Gmail and Microsoft
Graph. No platform-specific features (no Shopify).

## Non-goals (for now)

- Live chat, SMS, social channels
- AI agent (only a stub hook, see Phase 9)
- Multi-tenant SaaS hosting (design for it, don't build it)
- Mobile apps

## Decisions (locked 2026-12-27)

- **License:** GPL-3.0, keeping the repository's existing `LICENSE`.
- **First user:** a small team sharing an inbox.
- **First release:** SMTP/IMAP only. More transports and the AI draft hook come after it.
- **Transports after it (added 2026-12-27):** both domain-wide mail services and Microsoft 365 and
  Google accounts, in this order: Resend, Postmark, Microsoft Graph, Gmail, then Mailgun and Amazon
  SES. Admins connect them from an Integrations screen in the web app.
- **Hosting:** no residency requirements. A single-VPS docker-compose setup.
- **Language:** TypeScript end to end.
- **Runtime:** Bun 1.5+, for the apps, tooling and package management (changed from Node 2026-12-27).
- **Monorepo:** Bun workspaces.
- **API:** Fastify, with JSON Schema or Zod validation shared with the frontend.
- **Database:** PostgreSQL with Drizzle ORM and SQL migrations committed to the repo.
- **Queue:** BullMQ on Redis for inbound polling, outbound sending, rules, and webhook delivery.
- **Frontend:** Vite + React + TanStack Query. A plain SPA.
- **Assignees:** a ticket can have several (added 2026-12-27). It is unclaimed only with none.
- **Attachments:** local disk behind a storage interface, with an S3-compatible adapter later.
- **Testing:** Vitest for unit and integration tests, Playwright for end-to-end. Mailpit (SMTP) and
  GreenMail (IMAP) in docker-compose.

## Repo layout

```
apps/
  api/            Fastify server, routes, auth
  worker/         BullMQ workers (ingest, send, rules, webhooks)
  web/            Vite React UI
packages/
  core/           Domain types, status machine, action vocabulary (no I/O)
  db/             Drizzle schema, migrations, repositories
  transports/     MailTransport interface + smtp-imap, gmail, graph adapters
  threading/      Threading logic (pure functions, heavily tested)
  rules/          Rules engine (pure evaluation + action executor)
  shared/         Shared types and validation schemas
fixtures/
  eml/            Real-world .eml corpus for threading tests
docs/
  deliverability.md
  self-hosting.md
```

Keep `core`, `threading`, and `rules` free of I/O so they can be unit tested without a database or
mail server.

## Phase 0: skeleton

- Monorepo, TypeScript config, lint, format, and test scripts.
- docker-compose with Postgres, Redis, Mailpit, and GreenMail.
- CI that runs lint, typecheck, unit tests, and integration tests.
- Health endpoint and a running worker process that connects to Redis.

**Done when:** `bun run dev` brings up everything, and CI is green on an empty feature.

## Phase 1: data model

Migrations for:

- `mailboxes`: address, transport type, encrypted credentials reference, sync cursor, From name,
  DKIM status
- `customers`: primary email, name, custom fields (JSONB), merged_into_id
- `customer_identities`: additional emails per customer
- `conversations` (tickets): id, subject, status (`open`, `snoozed`, `closed`, `spam`, `trash`),
  snoozed_until, assignee_id, mailbox_id, customer_id, channel, language, timestamps
- `messages`: id, conversation_id, direction (`inbound`, `outbound`, `note`), author (customer or
  agent), body_text, body_html_sanitized, raw_mime_ref, sent_status (`queued`, `sending`, `sent`,
  `failed`), provider_message_id, created_at
- `message_ids`: rfc_message_id (unique), message_id → conversation_id index, used for threading
- `participants`: conversation_id, address, role (`from`, `to`, `cc`)
- `attachments`: message_id, filename, content type, size, storage key
- `tags`, `conversation_tags`
- `agents`, `teams`, `team_members`
- `conversation_reads`: how far each agent has read, for per-person unread markers
- `events`: transactional outbox for webhooks and rules (type, payload, delivered_at, attempts)
- `macros`, `rules`, `views`

**Done when:** migrations apply cleanly, and repository tests cover create, read, and merge of a
conversation.

## Phase 2: transport layer

Define the interface first:

```ts
interface MailTransport {
  readonly type: string;
  // Pull or stream new messages since an opaque cursor. Must be idempotent.
  fetchSince(cursor: string | null): Promise<{ messages: InboundMessage[]; nextCursor: string }>;
  // Send one outbound message. Returns the provider's ID if it has one.
  send(message: OutboundMessage): Promise<{ providerMessageId?: string }>;
  // Optional: health check and capability flags (push, labels, threads).
  capabilities(): TransportCapabilities;
}
```

Notes:

- `fetchSince` must be idempotent. Dedupe on RFC `Message-ID`, not on provider ID.
- Store the raw MIME for every inbound message before parsing, so parsers can be improved later.
- Build the SMTP/IMAP adapter first: IMAP IDLE with a poll fallback, and nodemailer for sending.
- Add contract tests that every adapter must pass, run against Mailpit and GreenMail.

**Done when:** an email sent to a GreenMail mailbox shows up as an inbound `InboundMessage`, and an
outbound message reaches Mailpit.

## Phase 3: threading

Pure logic in `packages/threading`. Write this ordering to `docs/threading.md` and implement it:

1. `In-Reply-To` matches a stored Message-ID → attach to that conversation
2. Any ID in `References` matches → attach; if several conversations match, choose the most recent
   and flag for review
3. Reply-To token (`support+t-<id>-<hmac>@domain`) with a valid HMAC → attach
4. Weak heuristics (normalized subject, known participant, 30-day window) → suggest only, never
   auto-attach
5. Otherwise → new conversation

Outbound headers:

- Generate and store our own `Message-ID`
- `In-Reply-To` = last message in the thread
- `References` = accumulated chain, trimmed past a sensible length
- `Reply-To` carries the signed token

Ignore and do not reply to: bounces (`MAILER-DAEMON`), `Auto-Submitted` other than `no`, and
`X-Auto-Response-Suppress` headers.

**Acceptance tests:** build a fixture corpus in `fixtures/eml/`. Cover Gmail, Outlook, Apple Mail,
and forwarded and CC'd threads. Include a case where headers are stripped and the token is the only
link. Each fixture has an expected conversation assignment. Target: all fixtures pass before any UI
work.

## Phase 4: ticket core

- Status machine in `packages/core`: open ↔ snoozed, open → closed, closed → open on new inbound
  message, spam and trash as terminal-ish states. Every transition is an event.
- Internal notes vs. public replies, as distinct message types.
- Send lifecycle: `queued` → `sending` → `sent` or `failed`, with retry and a manual resend. Make
  sends idempotent by message ID.
- Assignment, snooze with wake-up job, merge and split as first-class operations (merge re-points
  message IDs, split creates a new conversation).

- Connecting a mailbox offers **Import history** or **Start fresh** (only mail from then on).
  Imported conversations arrive closed and read for everyone, and no rules or auto-replies run on
  them. A later customer reply reopens the conversation as usual.
- History import reads the Sent folder as well as the inbox, so threads include the team's replies.

**Done when:** a conversation can go through every transition in a test suite, and a failed send can
be retried without duplicating mail.

## Phase 5: actions, macros, and rules

- One action vocabulary in `packages/core`: `reply`, `add_note`, `set_status`, `assign`, `add_tag`,
  `remove_tag`, `snooze`, `merge`, `set_field`.
- Macros are named lists of actions. Rules are `trigger + conditions + actions` with a fixed
  execution order.
- Triggers: `conversation.created`, `conversation.updated`, `message.inbound`,
  `conversation.assigned`, `snooze.expired`.
- The rules engine is pure evaluation plus an executor. Cap executions per conversation per minute
  to stop loops.

**Done when:** a rule fires on inbound mail, applies a macro, and the same macro run by hand
produces identical results.

## Phase 6: views and search

- Views are saved filters over status, assignee, team, channel, tags, mailbox, and language.
- An Unclaimed view lists open conversations with no assignee. A conversation leaves it as soon as
  it is assigned to a person; assigning only a team does not claim it.
- Indexes on `(status, assignee_id)`, `(mailbox_id, status)`, and tag joins.
- Full-text search on subject and message bodies (Postgres `tsvector`).

**Done when:** a view with 100k seeded conversations loads in under 300 ms on a dev machine.

## Phase 7: API and webhooks

- REST endpoints for conversations, messages, notes, customers, macros, views, and tags. Cursor
  pagination throughout.
- API keys scoped per agent or integration, with a per-key rate limit and 429 responses.
- Webhooks: the `events` outbox is written in the same transaction as the change. A worker delivers
  with signed payloads (HMAC), exponential backoff, and a dead-letter state.
- An OpenAPI spec generated from the route schemas.

**Done when:** a webhook receiver survives a 500 response, retries, and gets the event exactly once
from the receiver's point of view (using an event ID).

## Phase 8: web UI

- Unread markers per agent in the conversation list.
- Tickets are listed in a narrow left-hand drawer, grouped into collapsible categories with a count
  on each (for example Unclaimed, Mine, Snoozed, Closed). Thread and composer sit to the right.
- Each ticket in the drawer is a compact card: customer, age, subject, assignee, unread marker.
- Composer with macros, internal note toggle, and a visible send state per message.
- Customer sidebar with history and custom fields.
- Keyboard shortcuts for next, assign, snooze, and close.

**Done when:** an agent can work a conversation end to end with the keyboard.

## Phase 9: more transports and the AI hook (after the first release)

- Resend adapter (receiving API and SMTP), then Postmark.
- Microsoft Graph adapter with OAuth and delta queries, then Gmail with OAuth and history IDs.
- Mailgun and Amazon SES after those. Every adapter passes the contract tests.
- An Integrations screen for admins, and a choice of connection in the setup wizard.
- AI hook: a `drafter` interface that returns a draft for a conversation. Drafts are stored as
  messages with `sent_status = draft` and need a human to approve before sending. No autonomous
  sending in this phase.

## Phase 10: self-hosting and release

- `docs/self-hosting.md` with a single-VPS docker-compose setup.
- `docs/deliverability.md`: SPF, DKIM, DMARC examples, and warm-up advice.
- Migrations-on-boot with a `--dry-run` flag.
- Backups documented for Postgres and attachments.
- Tagged release process and a changelog.

The first release is Phases 0–8 and 10.

## Proposed: mail filtering, Microsoft 365 and Google Workspace

Allowlist or blocklist mode for each mailbox, Exchange Online and Gmail mailboxes through their APIs,
single sign-on, and Tilde roles mapped from each platform's roles. Drafted in
[docs/plans/filtering-and-directory.md](docs/plans/filtering-and-directory.md) and not yet agreed.

## Security checklist (applies to every phase)

- Sanitize all HTML email bodies server-side (allowlist tags, strip scripts, block remote images by
  default).
- Encrypt mailbox credentials at rest. Never log them.
- Verify webhook and token signatures with constant-time comparison.
- Validate and size-limit attachments, and store them outside the web root.
- Rate-limit login and API key use.
- Treat inbound email content as untrusted in every template.

## Working agreements

- One phase or sub-task per branch and PR. Keep PRs under about 500 changed lines where possible.
- Write the failing test first for threading, the status machine, the rules engine, and the outbox.
- Don't add dependencies without a one-line justification in the PR description.
- Don't commit secrets. Use `.env.example` for configuration.
- Update `docs/` in the same PR as behavior changes.
- Stop and ask before changing the data model after Phase 1 has merged.
