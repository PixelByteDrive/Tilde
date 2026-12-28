# API

The full description is served at `/openapi.json`.

Sign in with `POST /auth/login` (a session cookie, for the web app) or send
`Authorization: Bearer <key>`. An agent's key acts as that agent. An integration key acts as
nobody: its replies are marked automatic, and it has no "mine" or unread markers. Every key and
session can see and work every ticket.

Agents have a role. An **admin** can also connect mailboxes (`POST /mailboxes`), add agents
(`POST /agents`, which emails them a link to choose a password), send a password reset or restore
access (`POST /agents/:id/password-reset`), change a role or remove access (`PATCH /agents/:id`;
`{"password": null}` removes access, ending their sessions and revoking their keys), create and delete macros, and create and delete shared
views. An **agent** manages only their own views. Integration keys are never admins. Make the first
admin with `bun run admin create-agent <email> <name> --admin`.

Keys and webhooks are managed with `bun run admin`, so only someone with access to the server
can create them.

Replies and notes take `text`, or `html` for formatting. HTML is reduced to the same safe tags as
incoming mail, and the plain-text version sent beside it is made from it.

`POST /conversations` starts a ticket by writing to someone: `to`, `subject`, `text` or `html`, and
`mailboxId` when there is more than one mailbox. It is assigned to the writer, and rules do not run
on it. `GET /search` takes the same filters as `GET /conversations`.

A ticket can have several assignees (`assigneeIds`). The `add_assignee` and `remove_assignee`
actions change one at a time; `assign` with `assigneeId` replaces them all. It counts as unclaimed
only when nobody is assigned, and a rule condition on `assigneeId` matches any one of them.

Tickets carry a `stage`: `new` until someone replies, then `waiting` on the customer, or `replied`
once they have answered.

Lists take `limit` (up to 200) and return `nextCursor`; pass it back as `cursor`. Over the limit
(120 requests a minute for a key, 600 for a signed-in agent, 10 login tries per email) the answer
is 429 with `Retry-After`.

Set `NODE_ENV=production` behind HTTPS so that session cookies are sent only over it.
