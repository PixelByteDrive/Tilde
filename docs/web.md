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
Snoozed, Resolved, then saved views, and at the bottom Spam and Trash, which show no count. Its divider can be dragged, or focused and moved with the arrow keys;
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

Everyone has a settings button beside their name, for their signature and notifications. People with
the **Manage macros** permission also see **Macros** there. The rest is for admins.
**Filtering** holds the [blocklists, allowlists and held mail](filtering.md). **Integrations** connects mailboxes: the settings
are tried against the mail servers and nothing is saved unless they work. **Sender name** is what
people see beside a mailbox's address. The picture next to it is chosen by the reader's mail app:
Gmail, for one, uses the photo of the sending address's Google account.

**Accounts** adds people, changes roles, sends password resets and removes access. Someone without
access cannot sign in and their API keys are revoked, but what they wrote stays. **Restore** lets
them back in. The last admin cannot be removed or given another role.

**Roles** says what people may do beyond reading tickets: write to customers, write notes, assign,
resolve, and so on. A developer, for one, can be let in to read tickets and write notes without being
able to answer a customer. Buttons someone may not use are left out, and the API
[refuses them too](api.md#roles).

**Rules** act on tickets by themselves, and **Macros** are steps people run in one go. See
[Macros and rules](rules.md).

## Selecting tickets

Point at a ticket in a list to get its checkbox, or right-click it (on a phone, a long press) and
choose **Select**. Once one is selected, every ticket shows its checkbox. Shift-click selects everything
from the last one to there, and Ctrl or ⌘ + click on a ticket adds just that one.

The bar under the lists says how many are selected, selects everything that is loaded, and can assign,
snooze, resolve or reopen, tag, mark as read or unread, and move to spam or the trash. While tickets
are selected, the keys for those act on them and not on the open ticket. Only tickets you can see
listed count: one that leaves the lists, or whose group you close, is not changed.

Each ticket is changed by itself. If some cannot be, the message says which and why, and those stay
selected. **Undo** puts everything back exactly as it was, such as the time a ticket was snoozed until
or the people on it, except on tickets that have changed since. Rules and webhooks see an undo as one
more change.

## Forwarding

**Forward…** in the menu of a message (⋯, or right-click), or in the menu beside Resolve, opens a new
message with the message in it, under who wrote it, when, to whom and about what. That menu also has
**Forward the conversation…**, which takes all of them, oldest first. You can write above it, change
what is forwarded, and take files off. Nobody is on **To** until you add someone.

- Internal notes and their files, and people who were on Bcc, are never in it. Messages that failed to
  send are left out of a conversation.
- It starts a ticket of its own, so answers to it stay out of the customer's ticket. The original gets
  an internal note that says who it went to, with a link. People on Bcc are counted there, not named.
- Files are not uploaded or stored again. Together they can be 25 MB, and any past that are named, so
  that you can download them and send them apart.
- Your signature goes under what you wrote, above what you forward.
- Tables become lines of text, and pictures inside the text are left out. A very long message is cut
  short, and of a very long conversation the latest messages are kept. The text says so.

## Spam and trash

**Move to trash** and **Spam** are in the ticket's menu, the right-click menu and the bar for selected
tickets. **Restore**, or **Not spam**, opens a ticket again. New mail on a ticket that is there stays
there with it, and nobody is told, so look in the group now and then if you expect an answer.

The trash keeps everything. Tilde never empties it and has no way to delete a ticket for good.

## Unread

Opening a ticket reads it, for you alone. **Mark as unread** is in the same menus. It holds, whatever
arrives, until you open the ticket again.

## Notifications

The title of the tab counts the unread open tickets that are yours or nobody's, up to 99+, and its icon
gets a dot.

**Notifications**, in settings beside Signature, turns on the browser's own, for a new unclaimed
ticket, a customer's answer on a ticket assigned to you, and a ticket that someone else or a rule gives
you. Clicking one opens the ticket. You are never told about what you did yourself, spam, trash,
out-of-office replies or imported history. Each is shown once, however many tabs are open, and more
than three at once become one that counts them. They name the customer and the subject, which anyone
who sees your screen can read.

- **Only while Tilde is open in a tab.** Closed tabs get nothing, and nothing is made up for later.
- The browser allows them for each device, so the choices are kept in the browser, not in your account.
- Browsers only offer them over HTTPS (or on the machine itself), and not on phones. If they are
  blocked, the page says so, and only the browser's own settings for the site can allow them.
- In a tab in the background they come within 15 seconds, or about a minute once it has been there for
  a while, because browsers slow such tabs down. Everything else rests there.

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
| `e`               | Resolve, reopen or restore    |
| `f`               | Forward the last message      |
| `u`               | Mark as unread                |
| `t`               | Move to trash, or restore     |
| `x` / `X`         | Select a ticket / up to there |
| Esc               | Clear the selection           |
| `/`               | Search                        |
| `?`               | Show shortcuts                |

The screen refreshes every 5 seconds. Formatted messages are shown in a sandboxed frame where
scripts cannot run and remote content cannot load.
