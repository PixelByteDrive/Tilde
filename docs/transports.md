# Mail transports

A transport implements `MailTransport` (`packages/transports/src/types.ts`) and must pass the
contract tests in `contract.ts`. There are two: `smtp-imap` and `resend`.

## SMTP/IMAP

- Use `security: 'tls'` or `'starttls'`. `'none'` sends passwords in clear text and is for local
  testing.
- Mail is read without marking it as read, moving it or deleting it.
- Mail is read oldest first, 50 at a time. `latestCursor` marks the current end of a folder.
- The Sent folder is found by its special use flag or name. Set `sentFolder` if the server uses
  something else.
- New mail is noticed through IMAP IDLE, with a poll every minute as a fallback.
- Messages over 40 MB are returned with their headers only and flagged `oversized`.

## Resend

- Mail is read through the receiving API, polled every 30 seconds, and sent through Resend's SMTP
  server. The API key needs full access.
- A signed `email.received` webhook at `/api/inbound/resend/<mailbox id>` starts a check at once.
  Polling carries on, so a missed webhook only delays the mail.
- Only mail with the mailbox address in To, Cc or Bcc is read, so one account can hold several.
- There is no Sent folder. Importing history brings in only the received mail Resend still holds.
- Resend replaces the `Message-ID` of sent mail with its own. Replies still thread by their `References` and
  the signed Reply-To address.
