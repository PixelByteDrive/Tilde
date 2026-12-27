# Views and search

A view is a saved set of filters: status, assignee (`none`, `me`, `others` or an agent), team,
mailbox, channel, language and tags. All must match. Every agent has Unclaimed, Mine, Teammates,
Snoozed and Closed, and can save more, shared or private.

Lists show the latest activity first, a page at a time, without merged conversations. Counts stop
at 1000.

Search covers subjects, messages and notes, leaves out spam and trash, and matches whole words in
any language (no stemming: `invoice` does not find `invoices`). Only the first 100,000 characters
of a message are searched.
