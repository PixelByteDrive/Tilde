# API

The full description is served at `/openapi.json`.

Sign in with `POST /auth/login` (a session cookie, for the web app) or send
`Authorization: Bearer <key>`. An agent's key acts as that agent. An integration key acts as
nobody: its replies are marked automatic, and it has no "mine" or unread markers.

## Roles

Whoever can sign in reads every ticket. What they may change depends on their role, and every request
is checked against it, whether it comes from the web app or a key. Without the permission it needs,
the answer is 403. A changed role counts from the next request.

| Permission        | Allows                                                                       |
| ----------------- | ---------------------------------------------------------------------------- |
| `tickets.reply`   | Replies, forwarding, starting tickets, new/reply drafts, resending           |
| `tickets.note`    | Internal notes and note drafts                                               |
| `tickets.assign`  | Changing who is assigned, and the team                                       |
| `tickets.status`  | Resolving, reopening and snoozing                                            |
| `tickets.discard` | Moving into spam or trash, and back out                                      |
| `tickets.edit`    | Tags, subject and language, and marking threading as checked                 |
| `tickets.merge`   | Merging and splitting                                                        |
| `customers.edit`  | A customer's name and custom fields                                          |
| `macros.manage`   | Adding, editing and deleting macros (only actions the maker may do too)      |
| `views.share`     | Adding, renaming and deleting shared views (own views need no permission)    |

Actions, bulk changes and macros are checked one action at a time, and are all or nothing: a macro
with a reply in it is refused to someone who may not reply. Undoing a bulk change is held to the same
permissions as making it. Uploading a file requires `tickets.reply` or `tickets.note`.
`GET /macros` says which ones you are `allowed` to run, and `GET /me` lists `admin` and your
`permissions`. Rules act for the desk without being limited by anyone's role, so rules and any macro
a rule runs can only be changed by an admin.

There are two built-in roles. **Admin** always has every permission, and is the only one that can
manage these, so that nobody can give themselves more than they were given:

- Mailboxes (`POST /mailboxes`, `PATCH /mailboxes/:id`, `GET /mailboxes/:id/receiving`,
  `PUT /mailboxes/:id/webhook`), because the links to choose a password are sent through them.
- Accounts: adding agents (`POST /agents`, which emails them a link to choose a password), sending
  a password reset or restoring access (`POST /agents/:id/password-reset`), and changing a role or
  removing access (`PATCH /agents/:id` with `{"roleId": 3}` or `{"password": null}`, which ends
  their sessions and revokes their keys).
- Roles: `GET` and `POST /roles`, `PATCH` and `DELETE /roles/:id`, with a `name` and `permissions`.
- Rules: `GET`, `POST`, `PUT /rules/order`, `PATCH` and `DELETE /rules/:id`.
- [Filtering](filtering.md), because it can keep customers' mail from the team: `GET` and
  `POST /filters` (`list` is `block` or `allow`, `value` an address or domain, `mailboxId` null for
  all), `DELETE /filters/:id`, `GET /held?before=&limit=`, `POST /held/:id/release` (answers 202;
  the ticket follows), and `filterMode` in `PATCH /mailboxes/:id`.

**Agent** starts with everything but `macros.manage` and `views.share`, and can be changed. A role
someone still has cannot be deleted (revoked keys do not hold on to it).

An agent's key always has the agent's current role. An integration key has a role of its own, never
admin: `bun run admin create-key <name> --role <role>`, or the agent role when left out. Make the
first admin with `bun run admin create-agent <email> <name> --admin`.

In the code, a route that changes something names its permission in `config.access`, and the API does
not start if one is missing.

## Requests

Keys and webhooks are managed with `bun run admin`, so only someone with access to the server
can create them.

Replies and notes take `text`, or `html` for formatting. HTML is reduced to the same safe tags as
incoming mail, and the plain-text version sent beside it is made from it.

To attach files, upload each one first: `POST /uploads?filename=photo.png`, with the file as the
request body and its type in `Content-Type`. It answers with an `id`. Name the ids in `uploadIds` when
sending a reply, a note or a new message. A file can be 25 MB, and so can all files of a message
together. Only the person or key that uploaded a file can use it, once, and nobody can read it before
it is sent. One that is not used within a day is removed.

```sh
curl -H "Authorization: Bearer $KEY" -H 'Content-Type: image/png' \
  --data-binary @photo.png 'https://support.example.org/api/uploads?filename=photo.png'
```

Replies and new messages get the signature of the agent who sends them, also with their key.
`"signature": false` leaves it out. `PATCH /me` with `{"signature": "<p>…</p>"}` sets your own, and
null removes it.

Drafts are private to their agent: `GET /drafts` has those of new messages, and
`GET /conversations/:id/drafts` those on a ticket. Save with `PUT /drafts/:id`, whose id is a UUID you
choose, or `PUT /conversations/:id/drafts/reply` (or `note`). Every save names in `base` the `version`
it was written on top of, null for a new draft. If that is not the latest, the answer is 409 with the
latest in `draft`, and nothing is saved. Pass `draftVersion` when sending to remove the draft in the
same step; it is refused if the draft has changed or was already sent. Discard one with
`DELETE /drafts/:id?version=…`.

A reply takes `to`, `cc` and `bcc`, each a list of addresses. Without `to` it goes to the ticket's
customer alone. `GET /conversations/:id` has the recipients the web app suggests in `replyTo`: the
latest writer in `to` and everyone else in `cc`, without your own mailboxes or `mailer-daemon@`.
Each message has its `author` (`name` and `email`), which is null when a rule wrote it.

`POST /conversations` starts a ticket by writing to someone: `to`, `subject`, `text` or `html`, and
`mailboxId` when there is more than one mailbox. `to` is one address or a list, whose first is the
ticket's customer; `cc` and `bcc` are lists. It is assigned to the writer, and rules do not run
on it. `GET /search` takes the same filters as `GET /conversations`.

`POST /conversations/:id/forward` prepares sending something on: one message with `messageId`, or without
it the conversation. It answers with `subject`, `html`, `mailboxId`, `files` (uploads that are yours to
use) and `leftOut`, the names of files that did not fit in 25 MB. Nothing is sent. Pass those to
`POST /conversations` with the new recipients, and with `forwardOf`, the original ticket's id, to leave
a note there. `timeZone`, such as `Europe/Paris`, is for the dates in it.

`POST /conversations/bulk` changes up to 200 tickets: `ids`, and either `actions` (only those that
assign, tag, snooze, set the status or mark as checked) or `read`, true or false. Each ticket is
changed by itself, and the answer has one of `results` for each, with `ok`, and `error` when it could
not be changed. `undo` is there when something changed. Send those as `changes` to
`POST /conversations/bulk/undo` to put the tickets back. One that has changed since is left alone.

`POST /conversations/:id/unread` marks a ticket as unread for you alone.

`GET /notifications` has what to tell an agent: `items`, newest first, each with the `id` of its event
and a `kind` (`new`, `answer` or `assigned`), and `unread`, how many open tickets of theirs or nobody's
they have not read, up to 100. Ask again with `after` set to the last `cursor`. An event of the last
minute can come again, so remember the ids you have seen.

A ticket can have several assignees (`assigneeIds`). The `add_assignee` and `remove_assignee`
actions change one at a time; `assign` with `assigneeId` replaces them all. It counts as unclaimed
only when nobody is assigned, and a rule condition on `assigneeId` matches any one of them.

`needsReview` is true when mail on a ticket may belong to another one. The `mark_checked` action
clears it.

Tickets carry a `stage`: `new` until someone replies, then `waiting` on the customer, or `replied`
once they have answered.

Rules are at `/rules`, for admins only: `GET` lists them in the order they run, `POST` adds one at the
end, `PATCH /rules/:id` changes any of `name`, `trigger`, `conditions`, `actions` and `enabled`, and
`PUT /rules/order` takes `ids`, every rule's id in the new order. It answers 409 if a rule was added or
deleted in the meantime. `PATCH /macros/:id` changes a macro's `name` or `actions` (only admins can
change a macro that a rule runs), and deleting one that a rule runs answers 409. `PATCH /views/:id`
renames a view. What rules and macros can hold is in [Macros and rules](rules.md).

The `merge` action moves everything in a ticket into `targetId`, for good. The merged ticket stays
readable by its id, with `mergedIntoId` saying which one replaced it.
`POST /conversations/:id/split` moves `messageIds` to a new ticket, with an optional `subject`, and
answers with its `id`. At least one message has to stay.

Lists take `limit` (up to 200) and return `nextCursor`; pass it back as `cursor`. Over the limit
(120 requests a minute for a key, 600 for a signed-in agent, 10 login tries per email) the answer
is 429 with `Retry-After`.

Set `NODE_ENV=production` behind HTTPS so that session cookies are sent only over it.
