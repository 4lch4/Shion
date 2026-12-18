import { logger as defaultLogger, type Logger } from '@4lch4/logger'
import { describeError } from './errors'
import type { SendNotification } from './shion'

/** Polls in a row that must fail before the warning goes out, unless the caller says otherwise. */
export const defaultFailuresBeforeWarning = 2

export interface OutageReporter {
  /**
   * A poll failed. Logs every failure, and sends one warning per outage, once
   * `failuresBeforeWarning` polls in a row have failed, retrying until Shion accepts it.
   */
  failed(error: unknown): Promise<void>
  /** A poll worked again. Resets the failure count, and says so once if the outage was reported. */
  recovered(): Promise<void>
}

export interface OutageReporterOptions {
  readonly send: SendNotification
  readonly source: string
  /** The Topic both the warning and the recovery notice carry, such as `models`. */
  readonly topic?: string
  /** What the Watcher checks, for the Notification text, such as "OpenCode's models". */
  readonly subject: string
  /** How many polls in a row must fail before the warning goes out. Defaults to 2. */
  readonly failuresBeforeWarning?: number
  /** Where failed checks and unsent Notifications are logged. Defaults to one from the environment. */
  readonly logger?: Logger
}

/**
 * Tells the Recipient when a Watcher can't do its job, and when it can again: one warning once
 * `failuresBeforeWarning` polls in a row have failed, rather than one per poll, and one info
 * Notification on recovery. A single failed poll that works again sends nothing, so a blip such as
 * models.dev redeploying stays quiet. `failed` is called every poll, so it stays quiet once the
 * warning is out.
 */
export function createOutageReporter(options: OutageReporterOptions): OutageReporter {
  const {
    send,
    source,
    topic,
    subject,
    failuresBeforeWarning = defaultFailuresBeforeWarning,
    logger = defaultLogger,
  } = options

  if (!Number.isInteger(failuresBeforeWarning) || failuresBeforeWarning < 1) {
    throw new Error('Invalid failuresBeforeWarning; expected an integer of at least 1.')
  }

  // The Topic is spread in only when one is set, so a caller that sets none sends the same body it
  // did before Topics existed: no `topic` key at all.
  const routing = topic === undefined ? {} : { topic }

  // True once the Recipient has been told, so the warning goes out once per outage.
  let reported = false
  // Polls in a row that have failed since the last good one.
  let failures = 0

  // What every record says about the check, so a Watcher's records can be told apart.
  const attributes = { 'notification.source': source, 'watcher.subject': subject }

  return {
    async failed(error) {
      failures += 1
      logger.warn('Check failed.', {
        ...attributes,
        'watcher.consecutive_failures': failures,
        error,
      })

      if (reported || failures < failuresBeforeWarning) {
        return
      }

      try {
        await send({
          source,
          level: 'warning',
          ...routing,
          text: `Can't check ${subject}: ${describeError(error)}\nI'll keep trying and tell you when it works again.`,
        })
        reported = true
      } catch (sendError) {
        // `reported` stays false, so the next poll tries the warning again. Until then the Recipient
        // doesn't know, which is why this is an error and the failed check only a warning.
        logger.error('Outage Notification not sent.', { ...attributes, error: sendError })
      }
    },

    async recovered() {
      failures = 0

      if (!reported) {
        return
      }

      try {
        await send({ source, level: 'info', ...routing, text: `Checking ${subject} again.` })
        reported = false
      } catch (sendError) {
        logger.error('Recovery Notification not sent.', { ...attributes, error: sendError })
      }
    },
  }
}
