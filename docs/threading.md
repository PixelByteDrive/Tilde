# Threading

Which conversation an incoming email belongs to. Implemented by `decideThread` in
`packages/threading`, in this order:

1. `In-Reply-To` names a stored Message-ID: attach.
2. Any ID in `References` is stored: attach. If several conversations match, the most recently
   active one wins and is flagged for review.
3. The message is addressed to `support+t-<id>-<hmac>@domain` with a valid signature: attach.
4. Same subject (ignoring `Re:`, `Fwd:` and the like), a known participant and activity in the
   last 30 days: **suggest** that conversation, but start a new one.
5. Otherwise: new conversation.

If rule 1 matches several conversations it is flagged the same way as rule 2.

## Outgoing replies

Each reply gets a new random `Message-ID`, `In-Reply-To` pointing at the last message, up to 20
`References` (the first and the latest), and a signed `Reply-To`. The signature is left off if
it would make the address's local part longer than 64 characters.

## Automated mail

Bounces, anything `Auto-Submitted` other than `no`, and mail with `X-Auto-Response-Suppress` are
marked `automated`. They are still threaded and kept, but must never get an automatic reply.

## Fixtures

`fixtures/eml` holds one email per case and `expected.json` the right answer for each. They are
hand-written to mimic Gmail, Outlook and Apple Mail, not captured from real mail.
