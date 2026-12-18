---
'@shion/watcher-kit': minor
---

`runWatcher` and `createOutageReporter` take a `logger` from `@4lch4/logger` in place of `log`, and default to one built from the environment. A failed check is logged as a warning, and a Notification the kit couldn't hand to Shion as an error.
