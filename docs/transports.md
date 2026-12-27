# Mail transports

A transport implements `MailTransport` (`packages/transports/src/types.ts`) and must pass the
contract tests in `contract.ts`. `smtp-imap` is the only one so far.

## SMTP/IMAP

- Use `security: 'tls'` or `'starttls'`. `'none'` sends passwords in clear text and is for local
  testing.
- Mail is read without marking it as read, moving it or deleting it.
- A newly connected mailbox is read from its oldest message, 50 at a time.
- New mail is noticed through IMAP IDLE, with a poll every minute as a fallback.
- Messages over 40 MB are returned with their headers only and flagged `oversized`.
