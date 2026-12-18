---
'shion': minor
---

Logs and errors go to PostHog when `POSTHOG_API_KEY` is set, and every Delivery is logged with its Source, Topic, Level, where it was delivered and the route it came in on, never its text. Rejected requests are logged too: a 401 with the route and the client's address, and a 422 with the route and the fields that failed. Without the key, Logs go to stdout only, as JSON lines. See `docs/logging.md`.
