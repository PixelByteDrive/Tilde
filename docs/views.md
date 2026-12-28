# Views and search

A view is a saved set of filters: status, assignee (`none`, `me`, `others` or an agent), team,
mailbox, channel, language and tags. All must match. Every agent has Unclaimed, Mine, Teammates,
Snoozed, Closed, Spam and Trash, and can save more.

To save one, choose filters above the ticket list, then **Save as a view…** in the same menu. It
appears below the built-in groups, with a menu to rename or delete it. A view is yours alone, unless an
admin ticks **Share with the team**. Only admins can rename or delete a shared one.

Lists show the latest activity first, a page at a time, without merged conversations. Counts stop
at 1000.

Search covers subjects, messages, notes, and the names and addresses of the people on a ticket. It
leaves out spam and trash.

- Words match by how they begin, in any language: `invo` finds `invoices`. A single letter matches
  only itself.
- All the words have to be in the same subject or message, or belong to the same person.
- `"in quotes"` finds exact words in that order, `-word` leaves out tickets that have it anywhere,
  and `or` finds either side. Past ten of `-` and `or`, the rest is ignored.
- Only the first 100,000 characters of a message are searched.

With 100,000 tickets and 200,000 messages, a search takes about 0.1 seconds, and under 0.3 for the
beginning of a very common word. A quoted phrase of very common words can take longer.
