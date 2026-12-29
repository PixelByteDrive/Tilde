# Filtering

Under **Settings → Filtering**, admins choose who can write to each mailbox.

| Mode | Who gets in |
| --- | --- |
| **Blocklist** (the default) | Everyone except senders on the blocklist |
| **Allowlist** | Senders on the allowlist, and answers to mail the team sent |

- An entry is an address (`ada@example.org`) or a domain (`example.org`, which covers its
  subdomains), for one mailbox or all of them. Tickets have **Filter sender** in their menu.
- Both lists are kept. Only the one for the mailbox's mode counts.
- `From` and `Reply-To` are both checked, so a website's contact form is judged by the visitor.
- An answer is mail to a signed reply address, or one that refers to a message the team sent.
- Imported history and the Sent folder are not filtered. A change affects mail that arrives after it.

## Held mail

Mail that is kept out is not a ticket. It makes no customer, runs no rules or auto-replies, sends no
notification and reaches no webhook. It is listed under **Held mail**, and stays there until an admin
releases it. The worker then turns it into a ticket, as if it had just arrived.

The raw message is stored like all other mail, and backups include it.

## Limits

A `From` line can be forged. An allowlist cuts noise, but does not prove who wrote.
