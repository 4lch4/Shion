import { describe, expect, test } from 'bun:test'
import { createTestLogger, type TestLogger } from '@4lch4/logger'
import { buildApi } from '../src/api'
import type { GatewayStatus } from '../src/bot'
import { type Deliver, type Delivered, DeliveryFailed } from '../src/delivery'
import { levels, type Notification, reservedTopics } from '../src/notification'
import { fakeCategoryView, loggedText } from './support'

const apiToken = 'test-token'

const gateway: GatewayStatus = {
  isReady: () => true,
  tag: () => 'shion#0001',
  uptimeMs: () => 1234,
}

function buildHarness(deliver: Deliver, logger: TestLogger = createTestLogger()) {
  return buildApi({ deliver, gateway, category: fakeCategoryView([]), apiToken, logger })
}

function messagesOf(logger: TestLogger): string[] {
  return logger.records.map(record => record.message)
}

function post(body: unknown, token: string | null = apiToken, path = '/v1/notifications'): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' }

  if (token !== null) {
    headers.authorization = `Bearer ${token}`
  }

  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

function recorder(result: Delivered = { deliveredTo: '#inbox' }) {
  const delivered: Notification[] = []

  const deliver: Deliver = async notification => {
    delivered.push(notification)

    return result
  }

  return { delivered, deliver }
}

async function statusOf(api: ReturnType<typeof buildHarness>): Promise<Record<string, unknown>> {
  const response = await api.handle(
    new Request('http://localhost/v1/status', {
      headers: { authorization: `Bearer ${apiToken}` },
    }),
  )

  return (await response.json()) as Record<string, unknown>
}

describe('POST /v1/notifications', () => {
  test('delivers a Notification and reports it', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    const response = await api.handle(post({ source: 'grafana', text: 'disk almost full' }))

    expect(response.status).toBe(200)
    expect(delivered).toEqual([{ source: 'grafana', level: 'info', text: 'disk almost full' }])
    expect(await response.json()).toMatchObject({
      source: 'grafana',
      level: 'info',
      status: 'delivered',
      deliveredTo: '#inbox',
    })
  })

  test('returns an id the caller can correlate', async () => {
    const { deliver } = recorder()
    const api = buildHarness(deliver)

    const response = await api.handle(post({ source: 'a', text: 'b' }))
    const body = (await response.json()) as { id: string; deliveredAt: string }

    expect(body.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(Number.isNaN(Date.parse(body.deliveredAt))).toBe(false)
  })

  test('accepts every Level the Gateway defines', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    for (const level of levels) {
      const response = await api.handle(post({ source: 'a', text: 'b', level }))

      expect(response.status).toBe(200)
    }

    expect(delivered.map(notification => notification.level)).toEqual([...levels])
  })

  test('rejects a Level outside the known set', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    const response = await api.handle(post({ source: 'a', text: 'b', level: 'nuclear' }))

    expect(response.status).toBe(422)
    expect(delivered).toEqual([])
  })

  test('rejects a Notification with no Source', async () => {
    const api = buildHarness(recorder().deliver)

    expect((await api.handle(post({ text: 'b' }))).status).toBe(422)
  })

  test('rejects a Notification with no text', async () => {
    const api = buildHarness(recorder().deliver)

    expect((await api.handle(post({ source: 'a' }))).status).toBe(422)
  })

  test('rejects empty text', async () => {
    const api = buildHarness(recorder().deliver)

    expect((await api.handle(post({ source: 'a', text: '' }))).status).toBe(422)
  })

  test('rejects text longer than Discord allows', async () => {
    const api = buildHarness(recorder().deliver)

    expect((await api.handle(post({ source: 'a', text: 'x'.repeat(2001) }))).status).toBe(422)
  })

  test('strips unknown properties, so the echoed level reveals a typo', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    const response = await api.handle(post({ source: 'a', text: 'b', lvl: 'critical' }))

    expect(response.status).toBe(200)
    expect(delivered).toEqual([{ source: 'a', level: 'info', text: 'b' }])
    expect(await response.json()).toMatchObject({ level: 'info' })
  })

  test('passes a valid Topic through', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    const response = await api.handle(post({ source: 'a', text: 'b', topic: 'deploy' }))

    expect(response.status).toBe(200)
    expect(delivered).toEqual([{ source: 'a', level: 'info', topic: 'deploy', text: 'b' }])
  })

  test('strips an unknown field named like a Topic', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    const response = await api.handle(post({ source: 'a', text: 'b', topik: 'deploy' }))

    expect(response.status).toBe(200)
    expect(delivered).toEqual([{ source: 'a', level: 'info', text: 'b' }])
  })

  for (const topic of ['CI', 'ci builds', 'ci_builds', '', 'x'.repeat(101)]) {
    test(`rejects the malformed Topic ${JSON.stringify(topic)}`, async () => {
      const { delivered, deliver } = recorder()
      const api = buildHarness(deliver)

      const response = await api.handle(post({ source: 'a', text: 'b', topic }))

      expect(response.status).toBe(422)
      expect(delivered).toEqual([])
    })
  }

  for (const level of ['info', 'critical'] as const) {
    for (const topic of reservedTopics) {
      test(`rejects the reserved Topic ${topic} at ${level}`, async () => {
        const { delivered, deliver } = recorder()
        const api = buildHarness(deliver)

        const response = await api.handle(post({ source: 'a', text: 'b', level, topic }))
        const message =
          topic === 'alerts'
            ? '`alerts` is reserved: send Level `critical` to deliver to the alerts channel.'
            : '`inbox` is reserved: omit the Topic to deliver to the inbox channel.'

        expect(response.status).toBe(422)
        expect(await response.json()).toEqual({
          error: { code: 'reserved_topic', message },
        })
        expect(delivered).toEqual([])
        expect(await statusOf(api)).toMatchObject({
          notifications: { accepted: 0, delivered: 0, failed: 0, rerouted: 0 },
        })
      })
    }
  }

  test('reports where Delivery landed', async () => {
    const api = buildHarness(recorder({ deliveredTo: '#deploy' }).deliver)

    expect(await (await api.handle(post({ source: 'a', text: 'b' }))).json()).toMatchObject({
      deliveredTo: '#deploy',
    })
  })

  test('reports a reroute', async () => {
    const api = buildHarness(
      recorder({
        deliveredTo: '#inbox',
        rerouted: { from: '#deploy', reasons: ['#deploy: Missing Permissions (50013)'] },
      }).deliver,
    )

    expect(await (await api.handle(post({ source: 'a', text: 'b' }))).json()).toMatchObject({
      deliveredTo: '#inbox',
      rerouted: {
        from: '#deploy',
        reasons: ['#deploy: Missing Permissions (50013)'],
      },
    })
  })

  test('rejects a request with no token', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    const response = await api.handle(post({ source: 'a', text: 'b' }, null))

    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toBe('Bearer')
    expect(delivered).toEqual([])
  })

  test('rejects a request with the wrong token', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    expect((await api.handle(post({ source: 'a', text: 'b' }, 'wrong-token'))).status).toBe(401)
    expect(delivered).toEqual([])
  })

  test('rejects a malformed authorization header', async () => {
    const api = buildHarness(recorder().deliver)

    const response = await api.handle(
      new Request('http://localhost/v1/notifications', {
        method: 'POST',
        headers: { authorization: 'Basic nonsense', 'content-type': 'application/json' },
        body: JSON.stringify({ source: 'a', text: 'b' }),
      }),
    )

    expect(response.status).toBe(401)
  })

  test('tells the caller every place a failed Delivery tried', async () => {
    const api = buildHarness(async () => {
      throw new DeliveryFailed([
        '#deploy: Missing Permissions (50013)',
        '#inbox: Unknown Channel (10003)',
        'DM: Cannot send messages to this user (50007)',
      ])
    })

    const response = await api.handle(post({ source: 'a', text: 'b' }))

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: {
        code: 'delivery_failed',
        message:
          '#deploy: Missing Permissions (50013); #inbox: Unknown Channel (10003); DM: Cannot send messages to this user (50007)',
      },
    })
  })

  test('describes a failure that carries no reasons', async () => {
    const api = buildHarness(async () => {
      throw new Error('socket hang up')
    })

    const response = await api.handle(post({ source: 'a', text: 'b' }))

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: { code: 'delivery_failed', message: 'socket hang up' },
    })
  })

  test('does not accept the wrong method', async () => {
    const api = buildHarness(recorder().deliver)

    const response = await api.handle(
      new Request('http://localhost/v1/notifications', {
        headers: { authorization: `Bearer ${apiToken}` },
      }),
    )

    expect(response.status).toBe(404)
  })

  test('404s an unknown path', async () => {
    const api = buildHarness(recorder().deliver)

    expect((await api.handle(new Request('http://localhost/v1/notifcations'))).status).toBe(404)
  })

  test('does not log the deprecation warning', async () => {
    const logger = createTestLogger()
    const api = buildHarness(recorder().deliver, logger)

    await api.handle(post({ source: 'grafana', text: 'b' }))

    expect(messagesOf(logger)).not.toContain('Deprecated route used.')
  })

  test('the endpoints are not mounted at the root', async () => {
    const api = buildHarness(recorder().deliver)

    expect((await api.handle(new Request('http://localhost/notifications'))).status).toBe(404)
    expect((await api.handle(new Request('http://localhost/messages'))).status).toBe(404)
    expect((await api.handle(new Request('http://localhost/status'))).status).toBe(404)
  })
})

describe('POST /v1/messages', () => {
  test('still delivers, as a deprecated alias of /v1/notifications', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    const response = await api.handle(post({ source: 'a', text: 'b' }, apiToken, '/v1/messages'))

    expect(response.status).toBe(200)
    expect(delivered).toEqual([{ source: 'a', level: 'info', text: 'b' }])
    expect(await response.json()).toMatchObject({ status: 'delivered' })
  })

  test('logs one warning naming the Source', async () => {
    const logger = createTestLogger()
    const api = buildHarness(recorder().deliver, logger)

    await api.handle(post({ source: 'grafana', text: 'b' }, apiToken, '/v1/messages'))

    expect(logger.records.filter(record => record.level === 'warn')).toEqual([
      {
        time: expect.any(Date),
        level: 'warn',
        message: 'Deprecated route used.',
        attributes: { 'http.route': '/v1/messages', 'notification.source': 'grafana' },
      },
    ])
  })

  test('logs the Delivery with the route it came in on', async () => {
    const logger = createTestLogger()
    const api = buildHarness(recorder().deliver, logger)

    await api.handle(post({ source: 'grafana', text: 'b' }, apiToken, '/v1/messages'))

    expect(
      logger.records.find(record => record.message === 'Notification delivered.')?.attributes,
    ).toMatchObject({ 'http.route': '/v1/messages' })
  })

  test('rejects a reserved Topic before the deprecation warning and the count', async () => {
    const logger = createTestLogger()
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver, logger)

    const response = await api.handle(
      post({ source: 'grafana', text: 'b', topic: 'alerts' }, apiToken, '/v1/messages'),
    )

    expect(response.status).toBe(422)
    expect(messagesOf(logger)).toEqual(['Request rejected.'])
    expect(delivered).toEqual([])
    expect(await statusOf(api)).toMatchObject({
      notifications: { accepted: 0, delivered: 0, failed: 0, rerouted: 0 },
    })
  })

  test('requires the API token', async () => {
    const { delivered, deliver } = recorder()
    const api = buildHarness(deliver)

    const response = await api.handle(post({ source: 'a', text: 'b' }, null, '/v1/messages'))

    expect(response.status).toBe(401)
    expect(delivered).toEqual([])
  })
})

describe('Logs', () => {
  // Distinctive, so a search of every record can't match anything else by chance.
  const text = 'log-must-not-contain-9d41b7e2'

  test('a Delivery writes one record with where it went, and never the text', async () => {
    const logger = createTestLogger()
    const api = buildHarness(recorder({ deliveredTo: '#deploy' }).deliver, logger)

    const response = await api.handle(
      post({ source: 'grafana', level: 'warning', topic: 'deploy', text }),
    )
    const { id } = (await response.json()) as { id: string }

    expect(logger.records).toEqual([
      {
        time: expect.any(Date),
        level: 'info',
        message: 'Notification delivered.',
        attributes: {
          'http.route': '/v1/notifications',
          'notification.id': id,
          'notification.source': 'grafana',
          'notification.level': 'warning',
          'notification.topic': 'deploy',
          'delivery.delivered_to': '#deploy',
        },
      },
    ])
    expect(loggedText(logger.records)).not.toContain(text)
  })

  test('a rerouted Delivery records where it was meant to go and why', async () => {
    const logger = createTestLogger()
    const api = buildHarness(
      recorder({
        deliveredTo: '#inbox',
        rerouted: { from: '#deploy', reasons: ['#deploy: Missing Permissions (50013)'] },
      }).deliver,
      logger,
    )

    await api.handle(post({ source: 'grafana', topic: 'deploy', text }))

    expect(logger.records).toHaveLength(1)
    expect(logger.records[0]?.attributes).toMatchObject({
      'notification.level': 'info',
      'delivery.delivered_to': '#inbox',
      'delivery.rerouted_from': '#deploy',
      'delivery.rerouted_reasons': ['#deploy: Missing Permissions (50013)'],
    })
    expect(loggedText(logger.records)).not.toContain(text)
  })

  test('a Notification with no Topic records none', async () => {
    const logger = createTestLogger()
    const api = buildHarness(recorder().deliver, logger)

    await api.handle(post({ source: 'grafana', text }))

    expect(logger.records[0]?.attributes).not.toHaveProperty('notification.topic')
  })

  test('a failed Delivery is an error with the error and the Notification, but not its text', async () => {
    const logger = createTestLogger()
    const failure = new DeliveryFailed(['DM: Cannot send messages to this user (50007)'])
    const api = buildHarness(async () => {
      throw failure
    }, logger)

    await api.handle(post({ source: 'grafana', level: 'critical', text }))

    expect(logger.records).toEqual([
      {
        time: expect.any(Date),
        level: 'error',
        message: 'Delivery failed.',
        attributes: {
          'http.route': '/v1/notifications',
          'notification.id': expect.any(String),
          'notification.source': 'grafana',
          'notification.level': 'critical',
          error: expect.anything(),
        },
      },
    ])
    expect(logger.records[0]?.attributes.error).toBe(failure)
    expect(loggedText(logger.records)).not.toContain(text)
  })

  test('a request without a valid token writes "Request unauthorized."', async () => {
    const logger = createTestLogger()
    const api = buildHarness(recorder().deliver, logger)

    await api.handle(post({ source: 'grafana', text }, 'wrong-token'))

    expect(logger.records).toEqual([
      {
        time: expect.any(Date),
        level: 'warn',
        message: 'Request unauthorized.',
        attributes: { 'http.route': '/v1/notifications' },
      },
    ])
    expect(loggedText(logger.records)).not.toContain('wrong-token')
    expect(loggedText(logger.records)).not.toContain(text)
  })

  test('an unauthorized status request records its route', async () => {
    const logger = createTestLogger()
    const api = buildHarness(recorder().deliver, logger)

    await api.handle(new Request('http://localhost/v1/status'))

    expect(logger.records[0]?.attributes).toEqual({ 'http.route': '/v1/status' })
  })

  test('a schema failure writes "Request rejected." with the failing fields, not the body', async () => {
    const logger = createTestLogger()
    const api = buildHarness(recorder().deliver, logger)

    const response = await api.handle(post({ source: 'grafana', level: 'nuclear', text }))

    expect(response.status).toBe(422)
    expect(logger.records).toEqual([
      {
        time: expect.any(Date),
        level: 'warn',
        message: 'Request rejected.',
        attributes: {
          'http.route': '/v1/notifications',
          'http.response.status_code': 422,
          'error.type': 'validation',
          'request.invalid_fields': ['/level'],
        },
      },
    ])
    expect(loggedText(logger.records)).not.toContain(text)
    expect(loggedText(logger.records)).not.toContain('nuclear')
  })

  test('a reserved Topic writes "Request rejected." without the body', async () => {
    const logger = createTestLogger()
    const api = buildHarness(recorder().deliver, logger)

    await api.handle(post({ source: 'grafana', topic: 'inbox', text }))

    expect(logger.records).toEqual([
      {
        time: expect.any(Date),
        level: 'warn',
        message: 'Request rejected.',
        attributes: {
          'http.route': '/v1/notifications',
          'http.response.status_code': 422,
          'error.type': 'reserved_topic',
          'request.invalid_fields': ['/topic'],
        },
      },
    ])
    expect(loggedText(logger.records)).not.toContain(text)
  })
})
