# Tilde

An intuitive and easily configurable online support client for average FOSS-first organization.

Early development. See [PLAN.md](PLAN.md) for the roadmap.

## Development

Requires [Bun](https://bun.sh) 1.5+ and Docker.

```sh
bun install
bun run dev
```

`bun run dev` starts Postgres, Redis, Mailpit and GreenMail, then the API, worker and web app.

| Service       | Address                      |
| ------------- | ---------------------------- |
| Web           | http://localhost:5173        |
| API health    | http://127.0.0.1:3300/health |
| Mailpit inbox | http://127.0.0.1:8026        |
| Postgres      | 127.0.0.1:5433               |
| Redis         | 127.0.0.1:6380               |
| GreenMail     | SMTP 3025, IMAP 3143         |

To fetch and send mail, copy `.env.example` to `.env` and set `TILDE_SECRET_KEY`.
There is no screen for connecting a mailbox yet.

Checks: `bun run lint`, `bun run format:check`, `bun run typecheck`, `bun run test`, and
`bun run test:integration` (needs `bun run services` first).
Use `bun run test`, not `bun test`, which starts Bun's own test runner instead of Vitest.
