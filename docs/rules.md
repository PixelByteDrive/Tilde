# Macros and rules

A **macro** is a named list of actions an agent runs. A **rule** is a trigger, conditions (all
must hold) and actions, which may include `apply_macro`. Both run through the same code.

Admins write both in Settings, under **Rules** and **Macros**, or over the API. Each reads back as a
sentence. Everyone can run macros, from the menu above the reply box.

- Actions: `reply`, `add_note`, `set_status`, `assign`, `add_assignee`, `remove_assignee`, `add_tag`, `remove_tag`, `snooze`,
  `merge`, `mark_checked`, `set_field` (`subject`, `language` or `customer.<name>`).
- Triggers: `conversation.created`, `conversation.updated`, `message.inbound`,
  `conversation.assigned`, `snooze.expired`.
- Conditions look at `subject`, `body`, `from`, `status`, `assigneeId`, `teamId`, `mailboxId`,
  `channel`, `language` and `tags`, with `is`, `is_not`, `contains`, `not_contains` and `is_empty`.
  Upper and lower case are the same. A rule without conditions runs every time.
- Rules run from the top of the list down. Each sees what earlier ones changed. A new one goes last.
- A rule can be turned off and kept.
- A macro is all or nothing. A failing rule is undone and logged, and the next one runs.
- At most 10 rules run per conversation per minute.
- Rules never reply when the latest customer mail was automated. Their replies are sent with
  `Auto-Submitted: auto-replied`.
- Imported history triggers nothing.

## Rules that write to customers

A rule with `reply`, or with a macro that has one, sends mail without anyone seeing it first. The list
marks it **Emails customers**, and the editor says so before it is saved. Try such a rule with a
condition only your own address meets before opening it to everyone.

## What is checked

A rule or macro is saved only when it could run: every action is filled in, and the people, teams,
mailboxes, tickets and macros it names exist. The answer says which part to fix, such as
“Action 2: Write the text”. A macro cannot be deleted while a rule runs it, even one that is off.
