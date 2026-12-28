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

The message box formats bold, italic, underline, strikethrough, lists, quotes and links
([Tiptap](https://tiptap.dev)). The usual Ctrl or ⌘ shortcuts work, and `- ` or `1. ` starts a list.

Each ticket says where it stands: **New ticket** (nobody has replied), **Response** (the customer
answered), **Follow up** (your team replied last and is waiting on them), **Snoozed** or **Resolved**. Hovering a
ticket in the list offers snooze and resolve.

Above the list are search, filters (status, assignee, tags) and compose, which writes to someone
new and starts a ticket. A reply can be sent and the ticket snoozed in one step.

Admins have a settings button beside their name. **Integrations** connects mailboxes: the settings
are tried against the mail servers and nothing is saved unless they work. **Accounts** adds people,
changes roles, sets passwords and removes access. Someone without access cannot sign in and their
API keys are revoked, but what they wrote stays. A new password lets them back in. The last admin
cannot be removed or made an agent.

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
