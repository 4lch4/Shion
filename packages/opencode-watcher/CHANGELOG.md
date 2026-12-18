# opencode-watcher

## 0.3.0

### Minor Changes

- [#96](https://github.com/4lch4/Shion/pull/96) [`1cd9a8f`](https://github.com/4lch4/Shion/commit/1cd9a8fb643f5ffd9ce4f3e7b6f9d41f9c8ccf59) Thanks [@4lch4-Agents](https://github.com/4lch4-Agents)! - Logs and errors go to PostHog when `POSTHOG_API_KEY` is set. Without it, Logs go to stdout only, as JSON lines.

### Patch Changes

- Updated dependencies [[`1cd9a8f`](https://github.com/4lch4/Shion/commit/1cd9a8fb643f5ffd9ce4f3e7b6f9d41f9c8ccf59)]:
  - @shion/watcher-kit@0.4.0

## 0.2.1

### Patch Changes

- [#92](https://github.com/4lch4/Shion/pull/92) [`7d61e0f`](https://github.com/4lch4/Shion/commit/7d61e0f83e2a39d98b27f1dbb74b9f63fc15674d) Thanks [@4lch4-Agents](https://github.com/4lch4-Agents)! - Run on Bun 1.4.5.

## 0.2.0

### Minor Changes

- [#65](https://github.com/4lch4/Shion/pull/65) [`07551ff`](https://github.com/4lch4/Shion/commit/07551ffe0472ab1fc1ff2a3644393b596714067d) Thanks [@4lch4](https://github.com/4lch4)! - Every Notification now carries the Topic `models`, so it lands in the `#models` channel instead of
  `#inbox`.

### Patch Changes

- Updated dependencies [[`07551ff`](https://github.com/4lch4/Shion/commit/07551ffe0472ab1fc1ff2a3644393b596714067d)]:
  - @shion/watcher-kit@0.3.0

## 0.1.3

### Patch Changes

- [#57](https://github.com/4lch4/Shion/pull/57) [`0a10876`](https://github.com/4lch4/Shion/commit/0a108768918143a4298b34e3165f30b0ac643200) Thanks [@4lch4](https://github.com/4lch4)! - The outage reporter now waits for two failed polls in a row before warning, so a single timeout
  (such as models.dev redeploying) no longer sends a warning and then a recovery Notification.
  `failuresBeforeWarning` changes the threshold, and defaults to 2.
- Updated dependencies [[`0a10876`](https://github.com/4lch4/Shion/commit/0a108768918143a4298b34e3165f30b0ac643200)]:
  - @shion/watcher-kit@0.2.0

## 0.1.2

### Patch Changes

- [#51](https://github.com/4lch4/Shion/pull/51) [`c1909c0`](https://github.com/4lch4/Shion/commit/c1909c09b0a8be76e8bb16cabe463ab50ac713dc) Thanks [@4lch4](https://github.com/4lch4)! - Posts Notifications to `POST /v1/notifications` through the updated `@shion/watcher-kit`, so this
  release needs Gateway 0.3.0 or newer. Nothing else about the Watcher changes; the release exists so
  the image is rebuilt and redeployed with the new kit.
- Updated dependencies [[`c1909c0`](https://github.com/4lch4/Shion/commit/c1909c09b0a8be76e8bb16cabe463ab50ac713dc)]:
  - @shion/watcher-kit@0.1.2

## 0.1.1

### Patch Changes

- [#32](https://github.com/4lch4/Shion/pull/32) [`9910b2e`](https://github.com/4lch4/Shion/commit/9910b2e39dd5754cecd18c148c16120e7c413f26) Thanks [@4lch4](https://github.com/4lch4)! - A Message is now a Notification: the kit exports `Notification` and `SendNotification` in place of
  `Message` and `SendMessage`. The kit still posts to `/v1/messages`, so it works with any Gateway.
  The OpenCode Watcher's first DM now says "I'll let you know when" a model changes.
- Updated dependencies [[`9910b2e`](https://github.com/4lch4/Shion/commit/9910b2e39dd5754cecd18c148c16120e7c413f26)]:
  - @shion/watcher-kit@0.1.1

## 0.1.0

### Minor Changes

- [#23](https://github.com/4lch4/Shion/pull/23) [`3b2fa6d`](https://github.com/4lch4/Shion/commit/3b2fa6d7ed28f06730f9b5778f1d337378fa0a44) Thanks [@4lch4](https://github.com/4lch4)! - The OpenCode watcher ships as its own image, `4lch4/shion-opencode-watcher`, and its own app on
  AICGEN00, so a Watcher change no longer releases or restarts the Gateway, and a Watcher that won't
  start rolls back only itself. Its shared code moves to the new `@shion/watcher-kit` package: the
  Message client for `POST /v1/messages`, the JSON state file, config helpers, outage reporting, the
  heartbeat and the poll loop. Bad config now logs the reason and exits non-zero instead of idling,
  and a heartbeat file written on startup and after every poll attempt gives the container a
  healthcheck that `deploy-app` can wait on. The watcher keeps its behaviour: one Message per poll
  grouped by plan, the first-run "Free right now" Message, models.dev ETags, all sources or nothing,
  retaining the old snapshot when delivery fails, and the 2000-character limit.

### Patch Changes

- Updated dependencies [[`3b2fa6d`](https://github.com/4lch4/Shion/commit/3b2fa6d7ed28f06730f9b5778f1d337378fa0a44)]:
  - @shion/watcher-kit@0.1.0
