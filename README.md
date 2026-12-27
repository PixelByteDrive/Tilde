# Tilde

An intuitive and easily configurable online support client for average FOSS-first organization.

Early development. See [PLAN.md](PLAN.md) for the roadmap.

To run it for your team, see [self-hosting](docs/self-hosting.md) and
[deliverability](docs/deliverability.md).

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
Then, with `bun run dev` running:

```sh
bun run admin create-agent you@example.org "Your Name" --admin
bun run admin add-mailbox support@example.org fresh --imap imap.example.org:993 --smtp smtp.example.org:465
```

Checks: `bun run lint`, `bun run format:check`, `bun run typecheck`, `bun run test`, and
`bun run test:integration` and `bun run test:e2e` (both need `bun run services` first;
for the end-to-end tests also run `bunx --bun playwright install chromium` once).
Use `bun run test`, not `bun test`, which starts Bun's own test runner instead of Vitest.
