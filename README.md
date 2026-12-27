# Tilde

An intuitive and easily configurable online support client for average FOSS-first organization.

Early development. See [PLAN.md](PLAN.md) for the roadmap.

## Development

Requires Node 22.12+, pnpm (`corepack enable`) and Docker.

```sh
pnpm install
pnpm dev
```

`pnpm dev` starts Postgres, Redis, Mailpit and GreenMail, then the API, worker and web app.

| Service       | Address                      |
| ------------- | ---------------------------- |
| Web           | http://localhost:5173        |
| API health    | http://127.0.0.1:3300/health |
| Mailpit inbox | http://127.0.0.1:8026        |
| Postgres      | 127.0.0.1:5433               |
| Redis         | 127.0.0.1:6380               |
| GreenMail     | SMTP 3025, IMAP 3143         |

Checks: `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, and
`pnpm test:integration` (needs `pnpm services` first).
