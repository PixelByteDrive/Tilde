# Macros and rules

A **macro** is a named list of actions an agent runs. A **rule** is a trigger, conditions (all
must hold) and actions, which may include `apply_macro`. Both run through the same code.

- Actions: `reply`, `add_note`, `set_status`, `assign`, `add_assignee`, `remove_assignee`, `add_tag`, `remove_tag`, `snooze`,
  `merge`, `mark_checked`, `set_field` (`subject`, `language` or `customer.<name>`).
- Triggers: `conversation.created`, `conversation.updated`, `message.inbound`,
  `conversation.assigned`, `snooze.expired`.
- Rules run by `position`, then id. Each sees what earlier ones changed.
- A macro is all or nothing. A failing rule is undone and logged, and the next one runs.
- At most 10 rules run per conversation per minute.
- Rules never reply when the latest customer mail was automated. Their replies are sent with
  `Auto-Submitted: auto-replied`.
- Imported history triggers nothing.
