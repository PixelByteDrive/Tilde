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

## Merging conversations

Messages, Message-IDs, participants and tags move to the target. The source stays, closed, with
`merged_into_id` set. Messages added to it later go to the target.

## Unread markers

`conversation_reads` holds the last message each agent has seen. A conversation is unread for an
agent when it has a later message they did not write. After a merge, unread mail stays unread.
