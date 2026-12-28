# Sending

`queueReply` stores a reply as a `queued` message together with the exact mail to send (in the
`outbox` storage area). Internal notes (`addNote`) have no send status, so nothing can send them or
their files. Drafts are not messages, and nothing in the worker reads them.

The stored mail names its files by where they are in storage, and the sender reads them when it
sends. So a retry, after a failure or a partial refusal, sends the same files. `queueReply` takes
uploads, which only whoever made them can use and only once, and `files` that are already stored, such
as those of an earlier message. A message's files can be 25 MB together, because mail providers
commonly refuse more.

Forwarding (`prepareForward`) uses the same: it makes uploads that point at the files of the original
message, so nothing is copied. Our signed reply addresses are replaced by the mailbox's own in what is
forwarded, because whoever has one can write into the customer's ticket. The new message starts a
ticket, and `composeConversation` leaves the note on the original in the same transaction.

`queueReply` also adds the writer's signature, to both the formatted and the plain version. Mail
that no person wrote gets none.

A reply goes to the customer unless it says otherwise. Someone named twice gets one copy. `bcc`
recipients get the mail but appear in no header, are not added to the participants, and are kept
only in the stored mail. If one is refused, the `message.failed` event names them.

`queued` → `sending` → `sent` or `failed`. Every step writes an `events` row.

The database is the record of what to send. The sender checks it every few seconds and adds one
BullMQ job per queued message, so a lost job or a crash delays mail but does not drop it.

A message is never resent automatically unless the mail server certainly did not take it:

| What happened                                 | Result                                |
| --------------------------------------------- | ------------------------------------- |
| Could not connect, or a 4xx answer            | retried with a doubling delay         |
| A 5xx answer, a bad login or a setup problem  | `failed`, reason `refused`            |
| Dropped or timed out after connecting         | `failed`, reason `delivery_unknown`   |
| The process died mid-send                     | `failed`, reason `delivery_unknown`   |
| Some recipients refused                       | `failed`, reason `partially_refused`  |

The reason is on the `message.failed` event. `retryMessage` sends a failed message again. After a
partial refusal it goes to the refused recipients only. After `delivery_unknown` it may arrive
twice, which is why a person has to decide.
