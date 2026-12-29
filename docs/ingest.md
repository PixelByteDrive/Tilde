# Incoming mail

The worker (`apps/worker/src/ingest.ts`) turns mail into tickets.

## Connecting a mailbox

Nothing is read until `connectMailbox` has been called with one of:

- **fresh**: only mail that arrives from then on.
- **import**: also the inbox and Sent folder, read together in date order. History arrives closed,
  read by every existing agent, and writes no events, so no rules or auto-replies run on it. Sent
  mail, and inbox mail from the mailbox's own address, is filed as a sent reply with no author.

A customer's reply reopens an imported conversation like any other.

## New mail

- The raw MIME is stored before anything parses it. The sync cursor moves only after the mail
  before it is filed.
- A Message-ID that is already stored is skipped. Mail without one gets an ID made from its bytes.
- The mailbox's [filter](filtering.md) may hold a new message, which then makes no ticket.
- A customer's message reopens a conversation. An automatic out-of-office answer does not. One in spam or
  the trash stays there, with the new message on it, until someone restores it.
- Mail claiming to be from the mailbox's own address is shown as incoming, never reopens anything
  and writes no events. This stops loops, and the From line alone proves nothing.
- `Reply-To` names who wrote, if it is not one of Tilde's own addresses. A contact form that sends
  from `noreply@`, or from the mailbox's own address, so becomes a ticket with whoever filled it in.
  In imported history, that goes for mail from the mailbox to itself.
- A message that cannot be processed becomes a ticket, flagged for review, that names where the
  original is stored. Database and disk trouble instead leaves the cursor where it is, to retry.

## Untrusted content

HTML is reduced to an allowlist of formatting tags. Scripts, styles, forms, frames and image
sources are removed. Attachments over 25 MB, or past the fiftieth, stay in the raw message only.
Messages too large to download still open a ticket that says so.

## The Sent folder

After connecting, the Sent folder is read too, so replies written in another mail app appear on
their tickets. Mail the team starts that way is filed as a closed ticket, and nothing reacts to
it. Tilde's own replies are recognised by their Message-ID or signed `Reply-To` and skipped. New
Sent mail is picked up with the next inbox change or the one-minute poll.
