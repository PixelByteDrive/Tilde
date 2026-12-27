# API

The full description is served at `/openapi.json`.

Sign in with `POST /auth/login` (a session cookie, for the web app) or send
`Authorization: Bearer <key>`. An agent's key acts as that agent. An integration key acts as
nobody: its replies are marked automatic, and it has no "mine" or unread markers. Every key and
session can see and change everything on the desk. There are no roles yet.

Keys and webhooks are managed with `bun run admin`, so only someone with access to the server
can create them.

Lists take `limit` (up to 200) and return `nextCursor`; pass it back as `cursor`. Over the limit
(120 requests a minute for a key, 600 for a signed-in agent, 10 login tries per email) the answer
is 429 with `Retry-After`.

Set `NODE_ENV=production` behind HTTPS so that session cookies are sent only over it.
