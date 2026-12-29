# Plan: mail filtering, and Microsoft 365 and Google Workspace

Status: **draft, updated with answers to the first round of questions.** Nothing here is built. It
adds tables, so it needs agreement first (see the working agreements in [PLAN.md](../../PLAN.md)).

## 1. Mail filtering

### Behaviour

- Each shared mailbox is in one of two modes, which an admin can switch at any time:
  - **Blocklist** (the default): everyone gets in except listed senders.
  - **Allowlist**: only listed senders get in.
- Admins keep both lists. Only the one for the current mode applies, and switching keeps both.
- An entry is an address (`ada@example.org`) or a domain (`example.org`, which covers its
  subdomains), for one mailbox or for all of them.
- Both `From` and `Reply-To` are checked, so that a contact form is judged by the visitor. A match on
  either counts.
- In allowlist mode, an answer to mail the team sent still gets in: a valid signed reply address, or
  a reference to one of our Message-IDs.
- Switching to an empty allowlist would hold all new mail, so the screen says so first.
- A switch or a new entry affects mail that arrives afterwards. Existing tickets and held mail stay.
- Sent folder mail and imported history are not filtered.

### Held mail

Held mail is not deleted and does not become a ticket. It goes to a **Held** list with sender,
subject, date and the entry that matched. It creates no customer, runs no rules and sends no
notification. **Release** files it as if it had just arrived, without the filter. The raw message is
already stored before parsing, so release reads it from there. Held mail is kept, like the trash.

The simpler choice is to file it as `spam`, which needs no new screen. It is not the default because
each blocked sender would still become a customer and a ticket.

### Where it goes

- A pure function (`senders, entries, mode` → `let in` or `hold`) in `packages/core`,
  written test first.
- Called from `ingestMessage` (`apps/worker/src/incoming.ts`), after the account-mail and duplicate
  checks and before `storeIncoming`.
- The duplicate check must also look at held Message-IDs, or refetched mail is held twice.
- A message that cannot be parsed still becomes a ticket, as now.

### Data

- `mail_filters`: list (`allow` or `block`), kind, value (lowercased), mailbox_id (null is all), note, created_by.
- `held_messages`: mailbox_id, rfc_message_id (unique), raw_mime_ref, from, subject, received_at,
  provider_message_id, filter_id.
- `mailboxes.filter_mode`: `block` or `allow`.

### Who can use it

Admins only, because a filter can hide customers' mail. It has a screen under Settings, **Block
sender** and **Allow sender** on a ticket, and `/filters` and `/held` in the API.

A `From` line can be forged, so an allow list cuts noise but is not a security boundary. Checking
the provider's DMARC result could come later.

## 2. Microsoft 365 and Google Workspace

Three features: mailboxes, single sign-on and role mapping. An organization can use mailboxes
without the others. Tilde is self-hosted, so each operator registers an app in their own tenant or
Cloud project and pastes its IDs into Tilde. Setup documentation is part of the work.

### 2a. Receiving mailboxes

Like Resend: an admin connects the service under Settings, Integrations, and Tilde reads and sends
through its API. Each is a new `MailTransport` adapter that must pass the contract tests. No IMAP,
no SMTP AUTH and no mailbox passwords.

#### Exchange Online: Microsoft Graph

- **Connect once** for the organization (tenant, client id, secret or certificate), then add any
  support address by typing it. Shared mailboxes need no password and no sign-in.
- App-only `Mail.ReadWrite` (needed to write drafts) and `Mail.Send`, **limited to the support
  mailboxes** with Exchange's application RBAC. Without the limit the app reaches every mailbox.
- Receive: list Inbox and Sent Items oldest first after a (time, id) cursor, as the Resend adapter
  does, and download each message's raw MIME. Poll every 30 to 60 seconds. Push can come later.
- Send: create a draft from MIME, so that our headers go with it, then send it. Large files are added
  to the draft through an upload session (up to 150 MB), because a single request is limited to a few
  MB.

#### Google Workspace: Gmail API

- **Connect once** with the app's client id and secret, then **Add mailbox** and sign in as the
  support account. Tilde keeps that account's refresh token, which reaches no other mailbox.
- Scopes `gmail.readonly` and `gmail.send`. Tilde never changes the mailbox.
- Receive: the history API from a saved `historyId`, and raw messages. A history id usually lasts at
  least a week. When it has expired, list recent mail again; duplicates are already skipped.
- Send: upload the MIME, up to 35 MB, which just holds Tilde's 25 MB of attachments.
- The support address must be a real account. A `support@` that is only a Google Group has no
  mailbox to read.

The alternative is domain-wide delegation: add mailboxes without signing in to each, with a key that
can read every mailbox in the domain. Not proposed.

#### Both

- A new `mail_connections` table holds the organization's sealed credentials, and each mailbox points
  at its connection.
- Tokens refresh without changing `credentials_ref`, which would restart the worker's watcher.
- Threading does not depend on the provider keeping our `Message-ID`: the signed reply address and
  `References` still match, as with Resend. The address uses `+`, so test that it is delivered.

### 2b. Single sign-on and accounts

- OpenID Connect, authorization code with PKCE, for Entra ID and Google.
- Only the configured organization gets in: check `tid` for Microsoft and `hd` for Google, from the
  validated ID token.
- **The first sign-in creates the account** for someone whose role is mapped (2c), once an admin has
  opened registration. Anyone else is turned away, and no account is made.
- People are identified by (`tid`, `oid`) or Google's `sub`, never by email, which can change hands.
  An existing account is linked by an address the directory confirms, not an unverified claim.
- An account whose access an admin removed is not let back in or recreated by signing in.
- Password sign-in stays. An admin can require single sign-on, keeping at least one admin who can use
  a password.

Everyone who can sign in to Tilde reads every ticket, so the role mappings decide who can read
customer mail.

Traps in the current code:

- A password hash of null means access was removed, and `UNSET_PASSWORD` means invited. Someone who
  only uses single sign-on would be "invited", and **Forgot password** would give them a password.
  Requiring single sign-on has to close that, and the last-admin check has to count SSO admins.
- The session cookie is `SameSite=Strict`. The callback arrives from another site, so the state cookie
  must be `Lax`, and the step from the callback into the app needs a browser test.

### 2c. Role mapping

Only the mapping: an admin says which platform role gives which Tilde role. The platform's own
privileges are not read or copied; what a role allows is set in Tilde, under Settings, Roles.

| Platform | Roles read |
| --- | --- |
| Google Workspace | Admin roles, built-in and custom, including those held through a group |
| Entra ID | Directory roles, and app roles assigned to the Tilde app |

- A person has one Tilde role. Mappings are ordered and the first match wins.
- **Someone with no mapped role cannot access Tilde.** An admin can choose a default role for them
  instead. Until then there is none.
- Losing the last mapped role ends access, sessions and keys. Getting a mapped role again restores
  it. Access an admin removed by hand stays removed.
- Read at every sign-in and hourly, so a change does not wait for the person to sign in again.
  Someone disabled or deleted in the directory loses access, sessions and keys. A failed sync changes
  nothing.
- The sync never removes the last admin. Mapping something to `admin` asks for confirmation.
- A synced role cannot be edited by hand. Accounts made by hand are left alone.
- A Tilde role that a mapping uses cannot be deleted.

Google's admin roles are meant for running the Admin console, so most support staff will have none
and cannot get in. The organization creates custom admin roles for them, or sets a default role.

#### Setup comes first

Nobody can register until an admin has set Tilde up:

1. The installer makes the first admin, with a password, as it does now.
2. That admin connects Microsoft or Google and maps roles.
3. The admin turns on **Let people register**, which is off until then. It cannot be turned on
   without a working connection and at least one mapping or a default role.

While it is off, single sign-on works only for accounts that already exist.

### Data

- `directory_connections`: provider, tenant, client id, sealed secret, default role (none unless set),
  registration on or off, last sync.
- `agent_identities`: agent_id, provider, tenant, subject (unique together).
- `role_mappings`: connection, external role id, name, role_id, position.
- A source on an agent's role: by hand or synced.

## 3. Order of work

Each step is a branch and pull request, or a few, under about 500 changed lines.

| # | Step | Done when |
| --- | --- | --- |
| 1 | Filter modes, matching and ingest | In either mode the right mail is held, and nothing reacts to it |
| 2 | Filter screens and API | An admin can switch modes, block from a ticket and release a held message |
| 3 | Organization connections and the Graph adapter | Mail goes both ways on a real shared mailbox |
| 4 | Gmail API adapter | The same on a Workspace account |
| 5 | Single sign-on with account creation | Someone in the organization signs in, and anyone else cannot |
| 6 | Role mapping and sync | A role change in the directory shows in Tilde |

Filtering depends on none of the rest. Step 6 needs 5.

**Testing.** CI has no tenants, so token and API URLs are configurable and point at fakes, as
Resend's `apiUrl` does. Steps 3 to 6 also need a manual check against a real Microsoft 365 tenant and
Workspace domain. **Needed from you:** a test tenant of each, or someone who will run the checks.

## To check on real tenants first

Start steps 3 and 4 with a short trial of each.

- **Large attachments from a shared mailbox.** Microsoft's
  [large attachment guide](https://learn.microsoft.com/en-us/graph/outlook-large-attachments) warns of
  a known issue with upload sessions there. This is the largest risk in the Graph route.
- That Exchange's
  [application RBAC](https://learn.microsoft.com/Exchange/permissions-exo/application-rbac) really
  limits Graph. At least one report says it did not.
- What Exchange and Gmail do to our `Message-ID`, and that sent mail appears once in Tilde.
- That an app marked Internal in Workspace needs no Google verification for these scopes.
