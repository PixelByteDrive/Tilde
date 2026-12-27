# Web app

Built from [shadcn/ui](https://ui.shadcn.com) components (Radix, Tailwind). They live in
`apps/web/src/components/ui`; add more with `bunx --bun shadcn@latest add <name>` from `apps/web`.
Light or dark follows the system.

Tickets are in a drawer on the left, in collapsible groups: Unclaimed, Mine, Teammates, Snoozed,
Closed, then saved views. The thread and composer are in the middle, the customer on the right
(hidden on narrow screens).

| Key               | Does                          |
| ----------------- | ----------------------------- |
| `j` / `k`         | Next / previous ticket        |
| `r` / `n`         | Write a reply / a note        |
| Ctrl or ⌘ + Enter | Send                          |
| `c`               | Claim                         |
| `a` / `s`         | Assign / snooze               |
| `e`               | Close or reopen               |
| `/`               | Search                        |
| `?`               | Show shortcuts                |

The screen refreshes every 5 seconds. Formatted mail is shown in a sandboxed frame where scripts
cannot run and remote content cannot load.
