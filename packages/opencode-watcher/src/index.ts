// The OpenCode Watcher: a Source that polls which models OpenCode's Zen and Go plans offer and
// hands each change to the Gateway as a Notification. It runs as its own app and image; see
// docs/adr/0004-watchers-as-separate-images.md.
//
// A bad config logs the reason and exits non-zero, so `deploy-app`'s `--wait` fails and rolls back
// only this Watcher. Problems at run time, such as OpenCode or the Gateway being unreachable, are
// reported as Notifications and polling carries on.
import { createLogger } from '@4lch4/logger'
import {
  createHeartbeat,
  createJsonStateStore,
  createShionSender,
  runWatcher,
} from '@shion/watcher-kit'
import pkg from '../package.json'
import { createCatalog } from './catalog'
import { loadOpenCodeWatcherConfig, type OpenCodeWatcherConfig, source, topic } from './config'
import type { WatcherState } from './state'
import { createWatcher } from './watcher'

// The service name comes from OTEL_SERVICE_NAME, which the image sets.
const logger = createLogger({ version: pkg.version })

async function loadConfigOrExit(): Promise<OpenCodeWatcherConfig> {
  try {
    return loadOpenCodeWatcherConfig()
  } catch (error) {
    logger.error('Configuration invalid.', { error })
    await logger.shutdown()

    process.exit(1)
  }
}

async function main(): Promise<void> {
  const config = await loadConfigOrExit()
  const heartbeat = createHeartbeat(config.heartbeatFile)
  const watcher = createWatcher({
    catalog: createCatalog(),
    send: createShionSender(config.shionUrl, config.apiToken),
    store: createJsonStateStore<WatcherState>(config.stateFile),
    source,
    topic,
    logger,
  })

  await heartbeat.touch()
  logger.info('OpenCode Watcher started.', {
    'service.version': pkg.version,
    'watcher.poll_interval_seconds': config.pollIntervalMs / 1000,
    'shion.url': config.shionUrl,
  })

  await runWatcher({
    intervalMs: config.pollIntervalMs,
    logger,
    poll: async () => {
      try {
        const result = await watcher.poll()

        if (result.delivered > 0) {
          logger.info('Changes delivered.', { 'changes.count': result.delivered })
        }
      } finally {
        // Every attempt counts, successful or not: an outage at OpenCode mustn't fail the deploy.
        await heartbeat.touch()
      }
    },
  })
}

try {
  await main()
} catch (error) {
  logger.error('OpenCode Watcher stopped.', { error })
  process.exitCode = 1
} finally {
  // runWatcher returns once SIGINT or SIGTERM stops it; this sends what's queued before the exit.
  await logger.shutdown()
}
