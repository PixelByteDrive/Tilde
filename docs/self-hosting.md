# Self-hosting

Tilde runs on one server with Docker Compose: Postgres, Redis, the API, the worker, and Caddy,
which serves the web app and gets a TLS certificate by itself.

You need:

- A server with Docker and Docker Compose, on amd64 or arm64.
- A domain name pointing at it, with ports 80 and 443 open.
- A support mailbox: either reachable over IMAP and SMTP with a password or app password, or a
  domain that receives through [Resend](#resend). Gmail and Microsoft 365 accounts that only allow
  OAuth sign-in cannot be connected yet.

## Install

```sh
curl -fsSL https://github.com/PixelByteDrive/Tilde/releases/latest/download/install.sh | sh
```

It asks for your domain, makes the secrets, starts Tilde, creates your admin account and connects
the support mailbox over IMAP and SMTP or Resend, or leaves it for later. Everything goes in a `tilde` folder where you ran it. Passwords are typed
into Tilde's own prompts and do not end up in shell history. To read the script before running
it, download it first and run `sh install.sh`.

Copy `tilde/deploy/.env` somewhere safe off the server. Without `TILDE_SECRET_KEY` a restored
backup cannot read its mailbox passwords.

If something else on the server already uses port 80 or 443, the installer picks another one
(from 8080 or 8443 up), saves it as `HTTP_PORT` or `HTTPS_PORT` in `deploy/.env`, and tells you the
address to open. With a real domain, ports 80 and 443 still have to reach Tilde for it to get a
certificate, for example by forwarding them from the web server that holds them.

Before real customers write in, read [deliverability](deliverability.md).

## The `tilde` command

The installer adds a `tilde` command for everyday settings. Run it on the server for a menu, or
name what you want:

| Command                           | What it does                                    |
| --------------------------------- | ----------------------------------------------- |
| `tilde accounts`                  | List who can sign in                            |
| `tilde add-account [--admin]`     | Add an agent or an admin                        |
| `tilde reset-password [email]`    | Set a new password and sign them out everywhere |
| `tilde role [email] [role]`       | Change someone's role                           |
| `tilde upgrade`                   | Back up, then move to the newest release        |
| `tilde backup [folder]`           | [Back up](#backups), by default into `backups`  |
| `tilde status`                    | Show the version and what is running            |
| `tilde logs [service]`            | Follow the logs                                 |

It goes in `/usr/local/bin`, or `~/.local/bin` if that is not writable. If neither works, run
`deploy/tilde` in the `tilde` folder.

## Upgrade

Read the [changelog](https://github.com/PixelByteDrive/Tilde/blob/main/CHANGELOG.md), then run
`tilde upgrade`. It offers the newer release and backs up into `tilde/backups` before changing
anything. Running the install command again from the same place does the same, which is how to
upgrade an install that has no `tilde` command yet, or to finish a setup you skipped part of.

Migrations only go forward, so going back to an older release means setting `TILDE_VERSION` in
`deploy/.env` back and restoring the backup.

## More hostnames

The installer asks for other names that should open Tilde. To change them later, set
`TILDE_OTHER_HOSTNAMES` in `deploy/.env`, separated by spaces, and run
`docker compose -f deploy/docker-compose.yml up -d web` in the `tilde` folder. Each name must
point at this server, so Caddy can get its certificate. Sign-ins are separate for each name.

## Links in email

Password links point to `https://TILDE_DOMAIN`. If people open Tilde somewhere else, such as on
another port, set `PUBLIC_URL` in `deploy/.env`.

## More mailboxes

An admin can connect them in Tilde, under Settings, Integrations. Or in the `tilde` folder:

```sh
docker compose -f deploy/docker-compose.yml exec worker \
  bun apps/worker/src/admin.ts add-mailbox sales@example.org fresh \
  --imap imap.example.org:993 --smtp smtp.example.org:465
```

Add `--security starttls` if your provider uses STARTTLS (usually SMTP port 587); it applies to
both servers. The same `admin.ts` has the other [commands](api.md): API keys and webhooks.

### Resend

A mailbox can use [Resend](https://resend.com) instead of IMAP and SMTP. Enable receiving for the
domain in Resend and add the MX record it shows. If the domain already receives mail elsewhere, use
a subdomain, or forward the support address to one. Then, with an API key that has full access:

```sh
docker compose -f deploy/docker-compose.yml exec worker \
  bun apps/worker/src/admin.ts add-mailbox support@help.example.org fresh --resend
```

Tilde checks Resend for new mail every 30 seconds. To get it at once, open the mailbox under
Settings, Integrations, add a webhook in Resend with the URL shown there and the `email.received`
event, then paste the webhook's signing secret into Tilde. Resend must be able to reach the URL.

## Backups

```sh
deploy/backup.sh /var/backups/tilde
```

This writes a dated folder holding `database.dump` (Postgres) and `files.tar.gz` (raw mail,
attachments, files in unsent drafts, and encrypted mailbox passwords). It is safe while Tilde is running. The folder holds
customer mail: keep it private, and copy it off the server. `deploy/.env` is not included.

To run it nightly, add a line like this with `crontab -e`, and delete old folders as you see fit:

```
15 3 * * * cd /srv/tilde && deploy/backup.sh /var/backups/tilde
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
  address, or login rate limits will treat everyone as one client. Let it pass request bodies of 26 MB
  on `/api/uploads`, or files cannot be attached (in nginx, `client_max_body_size 30m`).

## Building the image yourself

Only needed to run changes of your own. In a clone of the repository:

```sh
docker build -t ghcr.io/pixelbytedrive/tilde:mine .
```

Then set `TILDE_VERSION=mine` in `deploy/.env`.
