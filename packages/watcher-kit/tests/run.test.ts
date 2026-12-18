import { describe, expect, test } from 'bun:test'
import { createTestLogger } from '@4lch4/logger'
import { runWatcher } from '../src/run'

describe('runWatcher', () => {
  test('logs the signal it stops on', async () => {
    const logger = createTestLogger()
    let polls = 0

    const loop = runWatcher({
      intervalMs: 60_000,
      logger,
      poll: async () => {
        polls += 1
      },
    })

    // The handler runWatcher installed, called directly so the test process isn't signalled.
    const handler = process.listeners('SIGTERM').at(-1) as () => void
    handler()
    await loop

    expect(polls).toBe(1)
    expect(logger.records).toEqual([
      {
        time: expect.any(Date),
        level: 'info',
        message: 'Shutting down.',
        attributes: { 'process.signal': 'SIGTERM' },
      },
    ])
  })

  test('polls straight away, then on the interval, until stopped', async () => {
    const controller = new AbortController()
    let polls = 0

    await runWatcher({
      intervalMs: 5,
      signal: controller.signal,
      logger: createTestLogger(),
      poll: async () => {
        polls += 1
        if (polls === 3) {
          controller.abort()
        }
      },
    })

    expect(polls).toBe(3)
  })

  test('logs a failed poll and keeps going', async () => {
    const controller = new AbortController()
    const logger = createTestLogger()
    const failure = new Error('catalog unavailable')
    let polls = 0

    await runWatcher({
      intervalMs: 5,
      signal: controller.signal,
      logger,
      poll: async () => {
        polls += 1

        if (polls === 1) {
          throw failure
        }

        if (polls === 2) {
          controller.abort()
        }
      },
    })

    expect(polls).toBe(2)
    expect(logger.records).toEqual([
      {
        time: expect.any(Date),
        level: 'error',
        message: 'Poll failed.',
        attributes: { error: expect.anything() },
      },
    ])
    expect(logger.records[0]?.attributes.error).toBe(failure)
  })

  test('stops during the wait rather than after the next poll', async () => {
    const controller = new AbortController()
    let polls = 0
    const started = Date.now()

    const loop = runWatcher({
      intervalMs: 60_000,
      signal: controller.signal,
      logger: createTestLogger(),
      poll: async () => {
        polls += 1
      },
    })

    setTimeout(() => controller.abort(), 10)
    await loop

    expect(polls).toBe(1)
    expect(Date.now() - started).toBeLessThan(5000)
  })

  test('does nothing when the signal is already aborted', async () => {
    let polls = 0

    await runWatcher({
      intervalMs: 5,
      signal: AbortSignal.abort(),
      logger: createTestLogger(),
      poll: async () => {
        polls += 1
      },
    })

    expect(polls).toBe(0)
  })
})
