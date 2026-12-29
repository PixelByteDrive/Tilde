# Changelog

## Unreleased

- Connect a Microsoft 365 or Google account by signing in, under Settings, Integrations. You register
  the app with Microsoft or Google yourself: see [self-hosting](docs/self-hosting.md#microsoft-365).
- Mailboxes can use Postmark, Mailgun or Amazon SES, from the web app, the `add-mailbox` command or
  the setup wizard.
- These five have been tested against stand-ins for each service, not against real accounts. Try one
  with a spare address first.
- If you use your own reverse proxy and Postmark, let it pass request bodies of 80 MB on
  `/api/inbound/postmark/`.
- A hook for suggested replies. A drafter that you plug in can propose an answer, which shows on the
  ticket until a person approves or discards it. Tilde ships no drafter and sends nothing to an AI
  service. See [suggested replies](docs/suggestions.md). The upgrade adds a send state to the
  database.
- API: `POST /mailboxes` takes the types `postmark`, `mailgun` and `ses`, and there are
  `POST /mailboxes/sign-in` and `GET /mailboxes/:id/webhook`.

## 0.8.0 - 2026-12-28

- A file refused for being too large no longer leaves its connection stuck on x64 servers, which
  could stall whatever was sent next.
- Roles. Admins can make roles of their own under Settings, Roles, and choose what each allows:
  writing to customers (including forwarding and new/reply drafts), internal notes, assigning,
  resolving, spam and trash, editing details (including marking threading as checked), merging and
  splitting, customers, macros and shared views. A developer can now read tickets and write notes
  without being able to answer a customer. The API holds every session and key to the same rules,
  including bulk changes, bulk undo, uploads and drafts. Rules, and macros a rule runs, stay
  admin-only.
- Everyone keeps what they could do. Existing integration keys get the agent role; new ones can be
  given another with `create-key --role`.
- API changes: an agent's `role` is now an object (`{ id, name, builtIn }`), `POST /agents` and
  `PATCH /agents/:id` take `roleId` instead of `role`, `GET /me` also returns `admin` and
  `permissions`, and `GET /macros` includes `allowed`.

## 0.7.0 - 2026-12-28

- Tilde is light or dark to match your system again, and changes with it while open. The dark look
  is the same as before. There is no setting for it in Tilde.
- If you run Tilde from a clone of the repository, Git now ignores an install in `tilde/` and any
  backups, so `git add .` cannot commit your mail and database. A Docker image built there leaves
  them out too.
- Replies reach everyone. A reply is addressed to whoever wrote last, with the others on the ticket
  on Cc, and you can see and change both before sending. Until now it went to the customer only.
- Bcc, on replies and new messages. Nobody else is told, and later replies leave them out.
- New messages can go to several people. The ticket is with the first of them.
- Messages show who really wrote them, when more than one person writes on a ticket.
- Mail with a `Reply-To` becomes a ticket with that person. Contact forms that send from `noreply@`
  or from your own address now show the visitor, and your answer reaches them. Tickets already
  there are not changed.
- Search finds people by name or address, and words by how they begin: "Brok" finds "Broken".
- "Mark as checked" clears the "check the threading" mark, on the ticket or by right-clicking it.
- API: `bcc` on `POST /conversations/:id/replies`; lists for `to`, `cc` and `bcc` on
  `POST /conversations` (one address in `to` still works); `replyTo` on a conversation; `author` on
  a message; `needsReview` in lists; and a `mark_checked` action. A reply without `to` still goes to
  the customer only.
- Rules, for admins, under Settings. Tag, assign, answer, snooze or resolve tickets by themselves, as
  mail arrives or a ticket changes. Put them in order, and turn them on and off. A rule that writes to
  customers is marked, because nobody sees its reply before it goes out.
- Macros can be written and edited under Settings too. One that a rule still runs cannot be deleted.
- Save the filters above the ticket list as a view, and rename or delete it. Admins can share a view
  with the team.
- Filter tickets by mailbox, by team, and by “Someone else”.
- Merge a ticket into another, or split messages off into a new one, from the menu beside Resolve.
  Links to a merged ticket now open the one that replaced it.
- In the API: `/rules`, `PATCH /macros/:id` and `PATCH /views/:id`. A macro or rule that names a person,
  team, mailbox, ticket or macro that does not exist is now refused, and errors say which part to fix.
- Attach files to replies, notes and new messages: choose them, drop them on the message box, or paste
  them. A message can carry 25 MB. If you run your own reverse proxy in front of Tilde, let it pass
  request bodies of 26 MB.
- Everyone can write a signature, under Settings, which now opens for agents too. It goes under the
  replies and new messages they send, and can be left out of a single one. Nobody has one until they
  write it.
- Drafts are kept on the server, so they survive a reload and follow you to another device. New
  messages you close are under Drafts, above the tickets. Only you can see yours.
- Backups no longer fail when a file is being uploaded or removed at that moment.
- In the API: `POST /uploads`, `uploadIds`, `signature` and `draftVersion` when sending, `/drafts`,
  `/conversations/:id/drafts`, and `PATCH /me`. An agent's key now adds that agent's signature, if they
  wrote one; send `"signature": false` to leave it out.
- Notifications in the browser, for new tickets, answers on your tickets, and tickets someone gives you.
  Everyone turns them on for themselves under Settings, for the browser they are in. They need HTTPS,
  and come only while Tilde is open in a tab. The tab's title counts your unread tickets.
- Forward a message or a whole conversation, with its files. It starts a ticket of its own, so the
  customer is not copied and answers stay apart, and the original gets a note that says who has it.
  Internal notes and Bcc never go along.
- Select several tickets to assign, snooze, resolve, tag, mark as read or unread, or move to spam or the
  trash in one go, with Undo. Tickets that cannot be changed are named, with the reason.
- Move tickets to the trash, and find them and spam in groups of their own at the bottom of the list.
  New mail on a ticket there stays there, as before. The trash keeps everything: Tilde never empties
  it.
- Mark a ticket as unread, for yourself. New keys: `f` forwards, `u` marks as unread, `t` moves to the
  trash and `x` selects.
- Every message has a menu button, so that what was only on right-click works by keyboard and on a
  phone.
- In the API: `/notifications`, `/conversations/bulk`, `/conversations/:id/forward`,
  `/conversations/:id/unread` and `forwardOf` on `POST /conversations`. The built-in views now include
  Spam and Trash, and `conversation.assigned` events say who did it in `byAgentId`.
- The upgrade adds two tables and a column. Nothing that is there changes.
- Names of customers and team members now open their profile: contact details and tickets. It
  shows in a dialog over what you are doing, with a button that copies a link to it as a page.

## 0.6.0 - 2026-12-28

- Right-click menus: on tickets in the list, messages, the customer, mailboxes and accounts. Links
  and selected text keep the browser's own menu.
- Tickets in a list carry `assigneeIds` in the API, beside `assigneeNames`.

## 0.5.0 - 2026-12-28

- Nobody sets another person's password any more. New accounts, resets and restored access are
  emailed a link to choose one, which works once and for 24 hours. This needs a connected mailbox.
  The API no longer takes a password in `POST /agents` or `PATCH /agents/:id`; use
  `POST /agents/:id/password-reset`.
- "Reset password" on the sign-in screen.
- Admins can set the sender name of each mailbox, under Settings, Integrations.
- Settings has a drawer on the left, and breadcrumbs showing where you are.
- A new `PUBLIC_URL` setting is where links in email point. The provided Compose file sets it from
  `TILDE_DOMAIN`.

## 0.4.1 - 2026-12-28

- Tilde can answer to more than one hostname. The installer asks on a new install; on an existing
  one, upgrade, set `TILDE_OTHER_HOSTNAMES` in `deploy/.env`, then run
  `docker compose -f deploy/docker-compose.yml up -d web`.

## 0.4.0 - 2026-12-28

- A new look for the inbox, sign-in and settings, with a favicon. Tilde is now always dark and no
  longer follows the system setting.
- Resend mailboxes can take a webhook, so new mail arrives at once instead of within 30 seconds.
- Password prompts in the command line show their label again.
- Tall dialogs scroll instead of running off the screen.

## 0.3.0 - 2026-12-28

- Settings, for admins. Under Integrations, connect a mailbox over Resend or IMAP and SMTP without
  the command line. The settings are checked first, and it says what to fix when they do not work.
  For Resend it shows the DNS record to add and whether it is in place.
- Under Accounts, add people, change roles, set new passwords, and remove or restore access.
- A `tilde` command on the server for accounts, password resets, roles, upgrades, backups, status
  and logs. Upgrade by running the install command once more to get it.
- The installer no longer asks about resetting passwords: use `tilde reset-password`.

## 0.2.3 - 2026-12-28

- Formatting or linking text in a new message no longer sends it, or loses it.
- Tickets open at their latest message, with a button to jump back to it.
- On narrow windows the customer's details open from a button on the ticket.
- Snoozing or resolving from the ticket list says so when it fails.
- Attachments are shown as cards, and loading and empty screens are clearer.

## 0.2.2 - 2026-12-28

- The setup wizard can reset someone's password: run it again. There is also an
  `admin.ts set-password` command.

## 0.2.1 - 2026-12-27

- The login screen no longer flickers to "Loading…" and wipes what you typed.
- A failed sign-in clears its message when you try again.

## 0.2.0 - 2026-12-27

- Mailboxes can use Resend instead of IMAP and SMTP.
- The setup wizard asks which of the two to connect, or neither yet.

## 0.1.1 - 2026-12-27

- A one-line install with a setup wizard, which also upgrades.

## 0.1.0 - 2026-12-27

First release.

- A shared inbox for one support address or several, over IMAP and SMTP, with optional import of
  history.
- Email threading by message headers and signed reply addresses.
- Writing new mail, rich text formatting, and sending a reply and snoozing in one step.
- Assigning several people to a ticket, ticket states (new, response, follow up) and list filters.
- Assignment, snooze, merge and split, internal notes, and per-person unread markers.
- Macros and rules, saved views and full-text search.
- A web app with keyboard shortcuts, and admin and agent roles.
- A REST API with keys and rate limits, and signed webhooks.
- One-server Docker Compose install from a published image (amd64 and arm64), with automatic
  TLS, migrations on start, backup and restore.
