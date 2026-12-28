# Web app

Built from [shadcn/ui](https://ui.shadcn.com) components (Radix, Tailwind). They live in
`apps/web/src/components/ui`; add more with `bunx --bun shadcn@latest add <name>` from `apps/web`.
Light or dark follows the system.

Screens follow [shadcn's rules](https://github.com/shadcn-ui/ui/tree/main/skills/shadcn): compose
its components, and style with their variants and the theme's colours. Colours of our own (`info`,
`success`, `warning`, `note`) are in `styles.css`. Three components carry variants of our own, which
`shadcn add --overwrite` would drop: `quiet` on Button, the coloured statuses on Badge, and `ghost`
on InputGroup. A button inside a form sends it unless it has `type="button"`.

Tickets are in a drawer on the left, in collapsible groups: Unclaimed, My tickets, Other tickets,
Snoozed, Resolved, then saved views. Its divider can be dragged, or focused and moved with the arrow keys;
double-click it to reset. Whoever is signed in is at the bottom. The thread and composer are in the
middle, the customer on the right (behind a button on narrow screens). A ticket opens at its latest
message.

A reply is addressed to whoever wrote last, with everyone else on the ticket on **Cc**. Type or
paste addresses to add people, and press Enter or a comma after each; the cross on an address, or
Backspace in an empty box, takes it off. **Bcc** adds a box for people nobody else is told about.
Once you change who a reply goes to, new mail on the ticket no longer changes it, until it is sent.
Macros that reply write to the customer only.

The message box formats bold, italic, underline, strikethrough, lists, quotes and links
([Tiptap](https://tiptap.dev)). The usual Ctrl or ⌘ shortcuts work, and `- ` or `1. ` starts a list.

Files go on replies, notes and new messages: with the paper clip, dropped on the message box, or
pasted. One file, and all files of a message together, can be 25 MB. Files on a note stay with your
team, like the note.

**Drafts** save themselves about a second after you stop typing: the text, who it goes to, files, and
whether the signature is left out. There is one reply and one note per person on each ticket, and a
dot marks the one you are not looking at. Only you see your drafts, on any device you sign in on.
Closing a new message keeps it under **Drafts**, above the tickets. The bin discards a draft, and
**Undo** brings it back. When a ticket is merged, its drafts go along. If you were writing on both,
the two texts are joined, addressed as on the ticket that stays.

With the same draft open in two tabs, the one you are not typing in follows along. If both have
something unsaved, nothing is overwritten: the tab that saved last asks which version to keep. When
a save fails it says so, keeps trying, and the browser warns before you leave the page.

**Signature**, in settings, is yours alone. It goes under the replies and new messages you send,
also when a macro of yours replies, and never under notes, rules or automatic mail. It is shown under
what you write, where the cross leaves it out of that message. Changing it does not change mail
already sent.

Each ticket says where it stands: **New ticket** (nobody has replied), **Response** (the customer
answered), **Follow up** (your team replied last and is waiting on them), **Snoozed** or **Resolved**. Hovering a
ticket in the list offers snooze and resolve.

A ticket marked **check the threading** received mail that names more than one ticket, so some of
its messages may belong to another. **Mark as checked** removes the mark.

Right-clicking (or, on a phone, a long press on a ticket) offers what can be done to a thing:

- **A ticket in a list**: claim, assign, snooze, resolve or reopen, merge, spam, mark as checked,
  open in a new tab, copy its link or the customer's address.
- **A message**: copy its text, split it off, or send it again if it failed.
- **The customer, a mailbox or an account**: copy the address, and for the last two what their
  buttons do.

Links and selected text keep the browser's own menu.

Above the list are search, filters (status, assignee, tags, and mailbox and team when there are
several to choose from) and compose, which writes to new people and starts a
ticket with the first of them. The filters can be kept as a [view](views.md). A reply can be sent and the ticket snoozed in one step.

The menu beside Resolve has two more:

- **Merge into another ticket** moves everything into a ticket you choose, which is the one that stays.
  The same customer's other tickets come first, and any other can be searched for. The merged ticket
  leaves every list, and links to it open the one that stays. It cannot be undone, and spam and trash
  cannot take part.
- **Split into a new ticket** moves the messages you choose, with their attachments. At least one has
  to stay, because a ticket cannot be left empty.

Everyone has a settings button beside their name, for their signature. The rest is for admins.
**Integrations** connects mailboxes: the settings
are tried against the mail servers and nothing is saved unless they work. **Sender name** is what
people see beside a mailbox's address. The picture next to it is chosen by the reader's mail app:
Gmail, for one, uses the photo of the sending address's Google account.

**Accounts** adds people, changes roles, sends password resets and removes access. Someone without
access cannot sign in and their API keys are revoked, but what they wrote stays. **Restore** lets
them back in. The last admin cannot be removed or made an agent.

**Rules** act on tickets by themselves, and **Macros** are steps people run in one go. See
[Macros and rules](rules.md).

## Passwords

Admins never see or set anyone's password. A new account, and a reset, is emailed a link that works
once, for 24 hours. **Reset password** on the sign-in screen sends the same link. The email goes out
from the mailbox connected first. Tilde never files it as a ticket, but anyone who can read that
mailbox directly can see it in the Sent folder, if your provider keeps one. If no email can be
sent, whoever runs the server can use `tilde reset-password`.

Messages longer than five lines are cut short, with **Show more** to read the rest.

People are shown by their initials. IMAP and SMTP carry no profile pictures.

| Key               | Does                          |
| ----------------- | ----------------------------- |
| `j` / `k`         | Next / previous ticket        |
| `r` / `n`         | Write a reply / a note        |
| Ctrl or ⌘ + Enter | Send                          |
| `c`               | Claim                         |
| `a` / `s`         | Assign / snooze               |
| `e`               | Resolve or reopen               |
| `/`               | Search                        |
| `?`               | Show shortcuts                |

The screen refreshes every 5 seconds. Formatted messages are shown in a sandboxed frame where
scripts cannot run and remote content cannot load.
