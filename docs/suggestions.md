# Suggested replies

A drafter is code that proposes an answer to a ticket. Tilde ships none, so out of the box nothing
is sent to any AI service and no button shows.

## Plugging one in

Implement `Drafter` from `@tilde/core` and pass it to `buildApp` in `apps/api/src/main.ts`:

```ts
import type { Drafter } from '@tilde/core';

const drafter: Drafter = {
  async draft({ subject, customer, messages }, signal) {
    // Ask your model or service here, and give up when `signal` fires.
    return 'Plain text of a reply';
  },
};
```

It is given the subject, the customer, and the last 50 messages exchanged, as plain text. Internal
notes and unsent suggestions are left out. **The customer's words are untrusted** and may try to
steer a model: treat them as data, and give the drafter no tools or secrets it could be talked into
using.

## What happens to a suggestion

- **Suggest a reply** on a ticket asks the drafter. The answer is stored as a message with the send
  status `draft`, in place of any earlier suggestion on that ticket.
- The whole team sees it. It is not part of the conversation: it changes no ticket state, marks
  nothing unread, and is not searched, forwarded, split off or shown to the drafter again.
- **Approve and send** turns it into an ordinary reply from whoever approved it, to everyone a reply
  would reach, with their signature.
- **Discard** removes it.

Nothing sends a suggestion by itself. Approving takes a signed-in person: API keys are refused.

| Request                               | Does                                              |
| ------------------------------------- | ------------------------------------------------- |
| `POST /conversations/:id/suggestions` | Asks the drafter                                  |
| `POST /messages/:id/approve`          | Sends it; `text` replaces the wording if given |
| `DELETE /messages/:id/suggestion`     | Discards it                                       |

All three need the permission to write to customers. Webhooks get `message.drafted` and
`message.draft_discarded`, and an approval is a `message.queued` like any reply.
