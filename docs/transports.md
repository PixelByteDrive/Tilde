# Mail transports

A transport implements `MailTransport` (`packages/transports/src/types.ts`) and must pass the
contract tests in `contract.ts`. There are seven: `smtp-imap`, `resend`, `postmark`, `mailgun`,
`ses`, `microsoft` and `gmail`. SMTP/IMAP is tested against GreenMail and Mailpit. The others are
tested against stand-ins for each service's API (`testing.ts`), not the services themselves.

| Transport   | Receives by                | Sends through | Sent folder | History import             |
| ----------- | -------------------------- | ------------- | ----------- | -------------------------- |
| `smtp-imap` | IMAP IDLE and polling      | SMTP          | yes         | inbox and Sent             |
| `resend`    | polling, webhook to hurry  | SMTP          | no          | what Resend still holds    |
| `postmark`  | webhook                    | SMTP          | no          | none                       |
| `mailgun`   | polling stored events      | API           | no          | what Mailgun still holds   |
| `ses`       | polling an S3 bucket       | API           | no          | what the bucket holds      |
| `microsoft` | delta queries              | Graph         | yes         | inbox and Sent             |
| `gmail`     | history IDs                | Gmail API     | yes         | inbox and Sent             |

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

## Postmark

- Postmark has no way to read received mail back whole, so it sends each one to Tilde by webhook,
  to `/api/inbound/postmark/<mailbox id>`. The URL carries a password, since Postmark signs nothing.
- The webhook must have **Include raw email content in JSON payload** on. Without it Tilde answers
  422 and Postmark tries again later.
- Mail waits in a spool under the storage folder until the worker files it, and is removed a week
  later.
- One Postmark server has one inbound webhook, so use a server for each mailbox.
- Sent mail keeps Tilde's `Message-ID`.

## Mailgun

- A route has to keep received mail with `store()`. Mail is found through the events API and
  fetched from Mailgun's storage.
- Mailgun keeps stored mail for a few days at most, depending on the plan. **If the worker is down
  for longer than that, the mail is gone.**
- Only mail for the mailbox address is read.

## Amazon SES

- A receipt rule has to write received mail to an S3 bucket. Tilde reads the bucket and never
  changes it.
- Every check lists all objects under the folder, so expire old ones with a lifecycle rule.
- Give each mailbox its own folder, and limit its rule to the address. Tilde files everything it
  finds there.
- SES puts its own `Message-ID` on sent mail. Replies thread by `References` and the signed
  Reply-To address.

## Microsoft 365

- Signs in with OAuth and uses Microsoft Graph. New mail is followed with delta queries and history
  is listed oldest first.
- The signed-in account's own mailbox, or one shared with it.
- Mail is read without marking it as read, moving it or deleting it. Sending mail over about 3 MB
  builds a draft first, which is why write access is asked for.

## Gmail and Google Workspace

- Signs in with OAuth and uses the Gmail API. New mail is followed by history ID. If Gmail has
  forgotten the history, Tilde carries on by time.
- The support address has to be the address of the account that signs in, not an alias or a group.
- Gmail may put its own `Message-ID` on sent mail. Replies still thread as above.
