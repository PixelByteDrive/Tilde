# Data model

The schema is defined in `packages/db/src/schema.ts`. Migrations live in `packages/db/drizzle`.

To change it, edit the schema, run `pnpm db:generate`, and commit the generated SQL.
Apply migrations with `pnpm db:migrate` (`pnpm dev` does this for you).

## Rules the database enforces

- Email addresses are stored lowercased.
- A conversation has `snoozed_until` exactly when its status is `snoozed`.
- Only outbound messages have a `sent_status`. Only inbound messages have a customer author.
- An RFC `Message-ID` is stored once across the whole installation, so the same email
  delivered to two mailboxes is kept once.

## Merging conversations

Messages, Message-IDs, participants and tags move to the target. The source stays, closed, with
`merged_into_id` set. Messages added to it later go to the target.
