# Logging

The Gateway and every Watcher write Logs through [`@4lch4/logger`](https://github.com/4lch4/Logger), following the logging convention in [Deploy-Methods](https://github.com/4lch4/Deploy-Methods/blob/main/logging/README.md). A Log is for agents, a Notification is for the Recipient, and neither turns into the other (see Log in [`CONTEXT.md`](../CONTEXT.md)). Nothing here sends a Notification.

Every record is written to stdout, one JSON object per line in the image. With `POSTHOG_API_KEY` set, the same record also goes to PostHog Logs, and an `error` record with an `error` attribute also creates an issue in PostHog's error tracking. Without the key, nothing leaves the container, so local runs and tests need no PostHog account.

## Configuration

| Variable                   | Set by                       | Use                                                                   |
| -------------------------- | ---------------------------- | --------------------------------------------------------------------- |
| `POSTHOG_API_KEY`          | the server's `.env`          | The PostHog project key (`phc_…`). Unset means stdout only.           |
| `POSTHOG_HOST`             | the server's `.env`, if ever | PostHog's host. Defaults to `https://us.i.posthog.com`.               |
| `OTEL_RESOURCE_ATTRIBUTES` | the server's `.env`          | `deployment.environment.name=production` on the server.               |
| `LOG_LEVEL`                | the server's `.env`, if ever | `error`, `warn`, `info` or `debug`. Defaults to `info` in the image.  |
| `OTEL_SERVICE_NAME`        | the image                    | `shion` for the Gateway, `opencode-watcher` for the OpenCode Watcher. |
| `VCS_REVISION`             | the image                    | The commit the image was built from. `release.yml` passes it in.      |

Each attribute on a record has one source: the image bakes in `OTEL_SERVICE_NAME` and `VCS_REVISION`, the code passes `service.version` from its own `package.json`, and the server's `.env` sets the environment and the key. Every one of these is optional, so the rollback floor stays where it is: an older image ignores them, and a newer one without them logs to stdout only. Both apps' `.env.example` files list them.

Outside the image, `NODE_ENV` isn't `production`, so the logger defaults to `debug`, writes readable lines to a terminal, and tags records `deployment.environment.name=development`.

## What is logged

Messages are fixed sentences, and anything that changes goes in an attribute, so one problem always groups as one issue. Attribute names come from OpenTelemetry where one exists (`http.route`, `client.address`, `server.port`) and are dotted names of our own otherwise.

**Never a Notification's text, and never a request body.** A record about a Notification carries its id, Source, Level and Topic. A request rejected by validation records which fields failed (such as `/level`), not their values. Every Caller shares `API_TOKEN` until [#21](https://github.com/4lch4/Shion/issues/21), so a record can't name the Caller.

### Gateway

| Level   | Message                       | Attributes                                                                                                                                                                         |
| ------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `info`  | `Notification delivered.`     | `http.route`, `notification.id`, `notification.source`, `notification.level`, `notification.topic`, `delivery.delivered_to`, `delivery.rerouted_from`, `delivery.rerouted_reasons` |
| `error` | `Delivery failed.`            | The same Notification attributes, and `error`                                                                                                                                      |
| `warn`  | `Delivery rerouted.`          | `delivery.intended`, `delivery.reason`, and `error` when a send threw                                                                                                              |
| `warn`  | `Deprecated route used.`      | `http.route` (`/v1/messages`), `notification.source`                                                                                                                               |
| `warn`  | `Request unauthorized.`       | `http.route`, `client.address`                                                                                                                                                     |
| `warn`  | `Request rejected.`           | `http.route`, `http.response.status_code`, `error.type` (`validation` or `reserved_topic`), `request.invalid_fields`                                                               |
| `info`  | `Discord connection ready.`   | `discord.user`                                                                                                                                                                     |
| `warn`  | `Discord connection lost.`    | `discord.shard.id`, `discord.shard.status` (`disconnected` or `reconnecting`), `discord.close_code`                                                                                |
| `info`  | `Discord connection resumed.` | `discord.shard.id`, `discord.replayed_events`                                                                                                                                      |
| `error` | `Discord client error.`       | `error`                                                                                                                                                                            |
| `warn`  | `Category needs attention.`   | `category.id`, `category.warning`                                                                                                                                                  |
| `info`  | `API listening.`              | `server.address`, `server.port`                                                                                                                                                    |
| `info`  | `Gateway started.`            | `service.version`, `category.id`, `category.topic_channels`                                                                                                                        |
| `info`  | `Shutting down.`              | `process.signal`                                                                                                                                                                   |
| `error` | `Gateway failed to start.`    | `error`                                                                                                                                                                            |

`http.route` is `/v1/notifications` or `/v1/messages`, so the `Notification delivered.` records show who still calls the deprecated alias. `bun run deploy:commands` logs `Registering command.`, `Command registered.` and `Command registration failed.` with `discord.command` and `discord.command.scope`.

### Watchers

| Level   | Message                           | From                   | Attributes                                                                        |
| ------- | --------------------------------- | ---------------------- | --------------------------------------------------------------------------------- |
| `warn`  | `Check failed.`                   | `createOutageReporter` | `notification.source`, `watcher.subject`, `watcher.consecutive_failures`, `error` |
| `error` | `Outage Notification not sent.`   | `createOutageReporter` | `notification.source`, `watcher.subject`, `error`                                 |
| `error` | `Recovery Notification not sent.` | `createOutageReporter` | `notification.source`, `watcher.subject`, `error`                                 |
| `error` | `Poll failed.`                    | `runWatcher`           | `error`                                                                           |
| `info`  | `Shutting down.`                  | `runWatcher`           | `process.signal`                                                                  |

The OpenCode Watcher adds `OpenCode Watcher started.`, `Baseline saved.`, `Changes delivered.` (`changes.count`), `Baseline not delivered.` and `Changes not delivered.` (both `error`, retried next poll), `Configuration invalid.` and `OpenCode Watcher stopped.`.

A check that fails is a `warn`, because the outage reporter handles it. Failing to hand the outage or recovery Notification to the Gateway is an `error`: the Recipient hasn't been told.

## In code

Each app creates one logger at startup with `createLogger({ version })`, with `version` from its own `package.json`, and passes it down. Its SIGINT and SIGTERM handling calls `await logger.shutdown()` before the process exits, so records queued for PostHog aren't lost.

The kit's `runWatcher` and `createOutageReporter` take that logger as their `logger` option:

```ts
import { createLogger } from '@4lch4/logger'
import { createOutageReporter, runWatcher } from '@shion/watcher-kit'
import pkg from '../package.json'

const logger = createLogger({ version: pkg.version })
const outage = createOutageReporter({ send, source, subject: 'the thing it checks', logger })

try {
  await runWatcher({ intervalMs: 300_000, poll, logger })
} finally {
  await logger.shutdown()
}
```

Without one, they use the logger `@4lch4/logger` builds from the environment. `runWatcher` never shuts its logger down; the caller does, once it returns.

The Gateway's `buildApi` and `createDeliverer` take a `logger` option the same way, and `createDiscordClient` takes it as its argument.

Tests pass `createTestLogger()` and assert on its `records`. A test that touches a Notification's text uses a distinctive one and checks that no record contains it; `loggedText` in `packages/gateway/tests/support.ts` serializes every record, errors included, for that search.
