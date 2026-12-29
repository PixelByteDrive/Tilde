# API

The full description is served at `/openapi.json`.

Sign in with `POST /auth/login` (a session cookie, for the web app) or send
`Authorization: Bearer <key>`. An agent's key acts as that agent. An integration key acts as
nobody: its replies are marked automatic, and it has no "mine" or unread markers. Every key and
session can see and work every ticket.

Agents have a role. An **admin** can also connect mailboxes (`POST /mailboxes`), add agents
(`POST /agents`, which emails them a link to choose a password), send a password reset or restore
access (`POST /agents/:id/password-reset`), change a role or remove access (`PATCH /agents/:id`;
`{"password": null}` removes access, ending their sessions and revoking their keys), and manage rules,
macros and shared views. An **agent** manages only their own views. Integration keys are never admins.
Make the first admin with `bun run admin create-agent <email> <name> --admin`.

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
deleted in the meantime. `PATCH /macros/:id` changes a macro's `name` or `actions`, and deleting one that
a rule runs answers 409. `PATCH /views/:id` renames a view. What rules and macros can hold is in
[Macros and rules](rules.md).

The `merge` action moves everything in a ticket into `targetId`, for good. The merged ticket stays
readable by its id, with `mergedIntoId` saying which one replaced it.
`POST /conversations/:id/split` moves `messageIds` to a new ticket, with an optional `subject`, and
answers with its `id`. At least one message has to stay.

Lists take `limit` (up to 200) and return `nextCursor`; pass it back as `cursor`. Over the limit
(120 requests a minute for a key, 600 for a signed-in agent, 10 login tries per email) the answer
is 429 with `Retry-After`.

Set `NODE_ENV=production` behind HTTPS so that session cookies are sent only over it.
