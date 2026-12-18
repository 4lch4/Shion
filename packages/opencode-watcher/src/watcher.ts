import { logger as defaultLogger, type Logger } from '@4lch4/logger'
import { createOutageReporter, type SendNotification, type StateStore } from '@shion/watcher-kit'
import type { Catalog, CatalogRead } from './catalog'
import { diffSnapshots, formatBaseline, formatChanges } from './changes'
import { stateVersion, type WatcherState } from './state'

export interface WatcherDeps {
  readonly catalog: Catalog
  readonly send: SendNotification
  readonly store: StateStore<WatcherState>
  readonly source: string
  /** The Topic every Notification this Watcher sends carries, outage notices included. */
  readonly topic: string
  /** Defaults to a logger built from the environment. */
  readonly logger?: Logger
}

export interface PollResult {
  /** Changes delivered by this poll. */
  readonly delivered: number
}

export interface Watcher {
  poll(): Promise<PollResult>
}

export function createWatcher(deps: WatcherDeps): Watcher {
  const { catalog, send, store, source, topic, logger = defaultLogger } = deps
  const outage = createOutageReporter({
    send,
    source,
    topic,
    subject: "OpenCode's models",
    logger,
  })
  let state: WatcherState | undefined

  async function save(last: CatalogRead): Promise<void> {
    state = { version: stateVersion, last }
    await store.save(state)
  }

  return {
    async poll() {
      if (state === undefined) {
        const loaded = await store.load()

        state = loaded?.version === stateVersion ? loaded : {}
      }

      const last = state.last
      let current: CatalogRead

      try {
        current = await catalog.read(last)
      } catch (error) {
        await outage.failed(error)

        return { delivered: 0 }
      }

      await outage.recovered()

      if (!last) {
        // First run: say what's free now and remember the catalog, rather than reporting every
        // model as new.
        try {
          await send({ source, level: 'info', topic, text: formatBaseline(current.snapshot) })
        } catch (error) {
          // Nothing is saved, so the next poll sends the baseline again.
          logger.error('Baseline not delivered.', { 'notification.source': source, error })

          return { delivered: 0 }
        }

        await save(current)
        logger.info('Baseline saved.', {
          'models.zen.count': current.snapshot.zen.live.length,
          'models.go.count': current.snapshot.go.live.length,
        })

        return { delivered: 0 }
      }

      const changes = diffSnapshots(last.snapshot, current.snapshot)

      if (changes.length > 0) {
        try {
          await send({ source, level: 'info', topic, text: formatChanges(changes) })
        } catch (error) {
          // Keep the old snapshot, so the next poll finds these changes again.
          logger.error('Changes not delivered.', {
            'notification.source': source,
            'changes.count': changes.length,
            error,
          })

          return { delivered: 0 }
        }
      }

      // Also covers edits nobody is told about, such as a renamed model, so they aren't compared
      // against forever.
      if (JSON.stringify(current) !== JSON.stringify(last)) {
        await save(current)
      }

      return { delivered: changes.length }
    },
  }
}
