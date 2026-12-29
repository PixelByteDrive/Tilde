# Data model

The schema is defined in `packages/db/src/schema.ts`. Migrations live in `packages/db/drizzle`.

To change it, edit the schema, run `bun run db:generate`, and commit the generated SQL.
Apply migrations with `bun run db:migrate` (`bun run dev` does this for you).

## Rules the database enforces

- Email addresses are stored lowercased.
- A conversation has `snoozed_until` exactly when its status is `snoozed`.
- Only outbound messages have a `sent_status`. Only inbound messages have a customer author.
- An RFC `Message-ID` is stored once across the whole installation, so the same email
  delivered to two mailboxes is kept once.

## Filtering

`mailboxes.filter_mode` says which list of `mail_filters` counts. A kept-out message is a row in
`held_messages`, unique per mailbox and Message-ID so that refetched mail is not held twice. Release
sets `released_at`; the worker files the message and removes the row.

## Merging conversations

Messages, Message-IDs, participants and tags move to the target. The source stays, closed, with
`merged_into_id` set. Messages added to it later go to the target.

## Ticket operations

Every change writes its row to the `events` outbox in the same transaction: assignment
(`conversation.assigned`, with `byAgentId`, which is null for a rule), status changes including snooze and wake
(`conversation.status_changed`), merge (`conversation.merged`) and split
(`conversation.split`).

- A snooze time must be in the future. The worker checks once a minute for due conversations.
- Splitting moves the chosen messages, with their Message-IDs, to a new conversation. It gets
  the same mailbox, assignees, team and participants, but no tags. It starts open, or stays in
  spam or trash if the source was there. Splitting away every message is refused. Unread mail
  stays unread.

## Drafts, uploads and signatures

- `drafts` holds what someone is writing: at most one reply and one note per person and ticket, and
  any number of new messages, which have no ticket. `version` changes on every save, and a save has to
  name the one it started from. Merging moves drafts to the target, and joins two by the same person.
- For a new message that sends something on, `drafts.recipients` also holds `forwardOf`, the original
  ticket.
- `uploads` holds files that are not sent yet. Each belongs to one agent or one integration key.
  Sending turns it into a row in `attachments` with the same `storage_key`. An hourly job removes
  uploads that have been in no draft for a day, unless an attachment has the same file. More than one
  attachment may share a `storage_key`, so check before deleting a file.
- `agents.signature_html` is sanitized. It is copied into each message as it is sent.

## Roles

`agents.role_id` points at `roles`, and so does `api_keys.role_id` for integration keys (revoked
keys may have it cleared when a role is deleted). Two roles are built in and always exist: `admin`,
whose permissions are not read because it has all, and `agent`. The permissions are listed in
`packages/shared/src/permissions.ts`. When adding one for something people can already do, give it
to the existing roles in a migration, or an upgrade takes it away.

## Unread markers

`conversation_reads` holds the last message each agent has seen. A conversation is unread for an
agent when it has a later message they did not write. After a merge, unread mail stays unread. Marking a
conversation as unread moves that back to before the last message someone else wrote.

## Upgrades

A production install applies pending migrations before the API and worker start (see
[self-hosting](self-hosting.md)). To see what an upgrade would run, without changing anything:

```sh
bun run db:migrate --dry-run
```

Processes that start together take turns. Migrations only go forward: code refuses to run against a
database that a newer version has migrated, and going back means restoring a backup.
