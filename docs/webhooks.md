# Webhooks

Tilde POSTs each event as JSON: `{ "id", "type", "createdAt", "data" }`.

| Header             | Value                                             |
| ------------------ | ------------------------------------------------- |
| `Tilde-Event-Id`   | Same for every attempt. Drop ids you have seen.   |
| `Tilde-Signature`  | `t=<unix seconds>,v1=<hex HMAC-SHA256>`           |

The signature covers `<t>.<raw body>` with the webhook's secret. Compare it in constant time and
reject old timestamps.

Any 2xx answer counts as delivered. Anything else, a redirect, or no answer in 10 seconds is
retried after 30 s, doubling each time. After 8 attempts the delivery is dead until someone
retries it (`bun run admin retry-webhooks`).

`data` carries ids, not message contents. Fetch what you need through the API.
