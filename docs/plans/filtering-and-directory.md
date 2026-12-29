# Plan: mail filtering, and Microsoft 365 and Google Workspace

Status: **draft for review.** Nothing here is built. It adds tables, so it needs agreement first
(see the working agreements in [PLAN.md](../../PLAN.md)).

Lines marked **Decide** are open questions. Each has the default this plan assumes.

## 1. Mail filtering

### Behaviour

- A filter entry is **allow** or **block**, for one address (`ada@example.org`) or a domain
  (`example.org`, which covers its subdomains). It applies to every mailbox, or to one.
- Each mailbox says what happens to senders on no list: **let in** (the default, so blocking is all
  that filters) or **hold** (only allowed senders get in).
- The most specific entry wins: an address before a domain, one mailbox before all mailboxes. A tie
  goes to allow.
- Both `From` and `Reply-To` are checked, so that a contact form is judged by the visitor. A block on
  either holds the message. An allow on either lets it in.
- In a mailbox that holds unknown senders, an answer to mail the team sent still gets in: a valid
  signed reply address, or a reference to one of our Message-IDs. A block still applies to it.
- Sent folder mail and imported history are not filtered.

**Decide:** is this what "either allow or block" means? The other reading is one mode per mailbox
with one list. Default: the above, which covers both.

### Held mail

Held mail is not deleted and does not become a ticket. It goes to a **Held** list with sender,
subject, date and the entry that matched. It creates no customer, runs no rules and sends no
notification. **Release** files it as if it had just arrived, without the filter. The raw message is
already stored before parsing, so release reads it from there. Held mail is kept, like the trash.

The simpler choice is to file it as `spam`, which needs no new screen. It is not the default because
each blocked sender would still become a customer and a ticket.

### Where it goes

- A pure function (`sender, recipients, entries, policy` → `let in` or `hold`) in `packages/core`,
  written test first.
- Called from `ingestMessage` (`apps/worker/src/incoming.ts`), after the account-mail and duplicate
  checks and before `storeIncoming`.
- The duplicate check must also look at held Message-IDs, or refetched mail is held twice.
- A message that cannot be parsed still becomes a ticket, as now.

### Data

- `mail_filters`: action, kind, value (lowercased), mailbox_id (null is all), note, created_by.
- `held_messages`: mailbox_id, rfc_message_id (unique), raw_mime_ref, from, subject, received_at,
  provider_message_id, filter_id.
- `mailboxes.unlisted`: `accept` or `hold`.

### Who can use it

Admins only, because a filter can hide customers' mail. It has a screen under Settings, **Block
sender** and **Allow sender** on a ticket, and `/filters` and `/held` in the API.

A `From` line can be forged, so an allow list cuts noise but is not a security boundary. Checking
the provider's DMARC result could come later.

## 2. Microsoft 365 and Google Workspace

Three features that share a provider but not permissions. Each can be turned on alone: single
sign-on, mailboxes, and directory sync. Tilde is self-hosted, so each operator registers an app in
their own tenant or Cloud project and pastes its IDs into Tilde. Setup documentation is part of the
work, not an afterthought.

### 2a. Single sign-on

- OpenID Connect, authorization code with PKCE, for Entra ID and Google.
- Only the configured tenant gets in: check `tid` for Microsoft and `hd` for Google, from the
  validated ID token.
- People are identified by (`tid`, `oid`) or Google's `sub`, never by email, which can change hands.
- First sign-in links to an existing account only where an admin or directory sync already named that
  person. An unverified email claim is never enough.
- Password sign-in stays. An admin can require single sign-on, keeping at least one admin who can use
  a password, so that a broken app registration does not lock everyone out.

Traps in the current code:

- A password hash of null means access was removed, and `UNSET_PASSWORD` means invited. Someone who
  only uses single sign-on would be "invited", and **Forgot password** would give them a password.
  Requiring single sign-on has to close that, and the last-admin check has to count SSO admins.
- The session cookie is `SameSite=Strict`. The callback arrives from another site, so the state cookie
  must be `Lax`, and the step from the callback into the app needs a browser test.

**Decide:** does a first sign-in create an account? Default: only for people in a mapped group (2c).

### 2b. Receiving mailboxes

| Route | Work | Trade-off |
| --- | --- | --- |
| **A. IMAP and SMTP with OAuth** | Small: the `smtp-imap` adapter gets an access token in place of a password | Microsoft needs SMTP AUTH enabled on the mailbox. Google needs the full-mail scope |
| **B. Graph and Gmail APIs** | Two new adapters | Narrower scopes. Graph limits a MIME send to about 4 MB, and Tilde allows 25 MB of attachments |

PLAN.md orders Graph and Gmail API adapters. **Decide:** default here is **A first**, to lift the
"cannot be connected yet" limit soonest, and B later if the trade-offs hurt. Both sit behind
`MailTransport` and must pass the contract tests.

- **Microsoft:** app-only access, limited to the support mailboxes with Exchange's role-based access
  control for applications. Without that limit the app can reach every mailbox. Shared mailboxes are
  the usual support address and must be tested early.
- **Google:** an admin signs in as the support account and Tilde keeps that account's refresh token.
  The alternative, domain-wide delegation, can reach every mailbox in the domain and is not proposed.
  A `support@` that is only a Google Group has no inbox: it needs a real account that receives it.
- Tokens are sealed like mailbox passwords. The worker reopens a mailbox when `credentials_ref`
  changes, so a rotated refresh token must be saved without restarting the watcher every hour.

Start each provider with a short trial on a real tenant: that our `Message-ID` and `References`
survive sending, that the Sent folder reads correctly, and that a shared mailbox works.

### 2c. Grouping people by their role on the platform

A sync reads the directory, and an admin maps what it finds to Tilde:

| From | Microsoft | Google |
| --- | --- | --- |
| Recommended | App roles assigned to the Tilde app | Groups |
| Also | Security groups, directory roles | Admin roles, organizational units |

| To | Rule |
| --- | --- |
| A Tilde **role** (permissions) | One per person. Mappings are ordered and the first match wins |
| A Tilde **team** (grouping) | All matches apply |

- Runs at sign-in and on a schedule (default hourly). Google's ID token carries no groups, and
  Microsoft's drops them past 200, so the sync calls the directory APIs with read-only scopes.
- Someone removed or disabled in the directory loses access, sessions and keys. A failed or partial
  sync changes nothing.
- The sync never removes the last admin. Mapping something to `admin` asks for confirmation.
- A synced role or team cannot be edited by hand. Accounts made by hand are left alone.
- A role that a mapping uses cannot be deleted.

Teams exist in the database and in filters, but **nothing can create one**: there is no screen, API
write or command. Team management has to come first.

**Decide:** which of the platform's "roles" do you mean, and should they set permissions, teams or
both? Default: the table above, both.

### Data

- `directory_connections`: provider, tenant, client id, sealed secret, settings, last sync.
- `agent_identities`: agent_id, provider, tenant, subject (unique together).
- `directory_mappings`: connection, kind, external id, name, role_id, team_id, position.
- A source on `team_members` and on an agent's role: by hand or synced.

## 3. Order of work

Each step is a branch and pull request, or a few, under about 500 changed lines.

| # | Step | Done when |
| --- | --- | --- |
| 1 | Filter matching and ingest | A blocked sender's mail is held, and nothing reacts to it |
| 2 | Filter screens and API | An admin can block from a ticket and release a held message |
| 3 | OAuth plumbing and Microsoft 365 mailbox | Mail goes both ways on a real shared mailbox |
| 4 | Google Workspace mailbox | The same on a Workspace account |
| 5 | Single sign-on | Someone in the tenant signs in, and anyone else cannot |
| 6 | Team management | Admins create teams and assign people and tickets to them |
| 7 | Directory sync and mappings | A group change in the directory shows in Tilde |

Filtering depends on none of the rest. Step 7 needs 5 and 6.

**Testing.** CI has no tenants, so token and directory URLs are configurable and point at fakes, as
Resend's `apiUrl` does. Steps 3, 4, 5 and 7 also need a manual check against a real Microsoft 365
tenant and Workspace domain. **Needed from you:** a test tenant of each, or someone who will run the
checks.

## To confirm before building

Read from search results on 2026-12-29, not tried:

- [Exchange application RBAC](https://learn.microsoft.com/Exchange/permissions-exo/application-rbac)
  limits app-only mail access. At least one report says it did not limit Graph, so test the limit.
- SMTP with app-only OAuth needs `SMTP.SendAsApp` or an RBAC assignment. Shared mailbox support for
  this flow was not confirmed.
- Graph's [MIME send](https://learn.microsoft.com/en-us/graph/outlook-send-mime-message) size limit.
- That an app marked Internal in Workspace needs no Google verification for mail scopes.
