# Self-hosting

Tilde runs on one server with Docker Compose: Postgres, Redis, the API, the worker, and Caddy,
which serves the web app and gets a TLS certificate by itself.

You need:

- A server with Docker and at least 2 GB of memory (building the web app is the hungry part).
- A domain name pointing at it, with ports 80 and 443 open.
- A support mailbox reachable over IMAP and SMTP with a password or app password. Gmail and
  Microsoft 365 accounts that only allow OAuth sign-in cannot be connected yet.

## Install

```sh
git clone https://github.com/PixelByteDrive/Tilde.git
cd Tilde
git checkout v0.1.0   # the newest release
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
```

Fill in `deploy/.env`: your domain, and two secrets made with the `openssl` commands shown there.
Copy the file somewhere safe off the server. Without `TILDE_SECRET_KEY` a restored backup cannot
read its mailbox passwords.

```sh
docker compose -f deploy/docker-compose.yml up -d --build
```

Database migrations run first; the API and worker wait for them.

## First account and mailbox

```sh
docker compose -f deploy/docker-compose.yml exec api \
  bun apps/worker/src/admin.ts create-agent you@example.org "Your Name" --admin

docker compose -f deploy/docker-compose.yml exec worker \
  bun apps/worker/src/admin.ts add-mailbox support@example.org fresh \
  --imap imap.example.org:993 --smtp smtp.example.org:465
```

Both ask for a password. Use `import` instead of `fresh` to bring in the mailbox's history, which
arrives closed and read. Use `--security starttls` if your provider uses STARTTLS (usually SMTP
port 587); it applies to both servers. The same `admin.ts` has the other
[commands](api.md): roles, API keys and webhooks.

Then open `https://your.domain` and sign in. Before real customers write in, read
[deliverability](deliverability.md).

## Upgrade

Take a backup, then:

```sh
git fetch --tags && git checkout v0.2.0   # the release you want
# Optional: see what the database would change, without changing it.
docker compose -f deploy/docker-compose.yml run --rm --build migrate \
  bun packages/db/src/migrate-cli.ts --dry-run
docker compose -f deploy/docker-compose.yml up -d --build
```

Read the [changelog](../CHANGELOG.md) first. Migrations only go forward, so going back to an older
release means checking it out and restoring the backup you took.

## Backups

```sh
deploy/backup.sh /var/backups/tilde
```

This writes a dated folder holding `database.dump` (Postgres) and `files.tar.gz` (raw mail,
attachments and encrypted mailbox passwords). It is safe while Tilde is running. The folder holds
customer mail: keep it private, and copy it off the server. `deploy/.env` is not included.

To run it nightly, add a line like this with `crontab -e`, and delete old folders as you see fit:

```
15 3 * * * cd /srv/Tilde && deploy/backup.sh /var/backups/tilde
```

## Restore

On a new server, install as above with your saved `deploy/.env`, then:

```sh
deploy/restore.sh /var/backups/tilde/20270101T031500Z --yes
```

It **deletes what the install holds now** and replaces it. Afterwards:

- Replies that were still waiting to go out are marked as not sent. Some may have gone out after
  the backup was taken, so check before pressing "Send again".
- Mail that arrived since the backup is read from the mailbox again, and rules run on it again,
  including any that reply automatically.

Try a restore once, on a spare machine, before you need it.

## Looking after it

- Logs: `docker compose -f deploy/docker-compose.yml logs -f api worker`
- Only Caddy's ports are published. Postgres and Redis are not reachable from outside.
- To try it without a domain, set `TILDE_DOMAIN=localhost`. Your browser will warn about Caddy's
  self-made certificate.
- Behind your own reverse proxy instead of Caddy, set `TRUST_PROXY` on the API to that proxy's
  address, or login rate limits will treat everyone as one client.
