# Mail transports

A transport implements `MailTransport` (`packages/transports/src/types.ts`) and must pass the
contract tests in `contract.ts`. `smtp-imap` is the only one so far.

## SMTP/IMAP

- Use `security: 'tls'` or `'starttls'`. `'none'` sends passwords in clear text and is for local
  testing.
- Mail is read without marking it as read, moving it or deleting it.
- Mail is read oldest first, 50 at a time. `latestCursor` marks the current end of a folder.
- The Sent folder is found by its special use flag or name. Set `sentFolder` if the server uses
  something else.
- New mail is noticed through IMAP IDLE, with a poll every minute as a fallback.
- Messages over 40 MB are returned with their headers only and flagged `oversized`.
