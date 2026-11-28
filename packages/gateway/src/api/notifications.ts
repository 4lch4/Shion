import type { Logger } from '@4lch4/logger'
import { Elysia } from 'elysia'
import { type Deliver, DeliveryFailed } from '../delivery'
import { isReservedTopic, type ReservedTopic } from '../notification'
import type { Counters } from './counters'
import { notificationBodySchema } from './schema'

const reservedTopicMessages = {
  alerts: '`alerts` is reserved: send Level `critical` to deliver to the alerts channel.',
  inbox: '`inbox` is reserved: omit the Topic to deliver to the inbox channel.',
} satisfies Record<ReservedTopic, string>

function describeFailure(error: unknown): string {
  if (error instanceof DeliveryFailed) {
    return error.message
  }

  return error instanceof Error ? error.message : 'Delivery failed for an unknown reason.'
}

function deliveryRoute(
  path: string,
  deliver: Deliver,
  counters: Counters,
  logger: Logger,
  detail: { deprecated?: boolean; description?: string } = {},
) {
  const deprecated = detail.deprecated === true
  const httpRoute = `/v1${path}`

  return new Elysia().post(
    path,
    async ({ body, status }) => {
      if (body.topic !== undefined && isReservedTopic(body.topic)) {
        logger.warn('Request rejected.', {
          'http.route': httpRoute,
          'http.response.status_code': 422,
          'error.type': 'reserved_topic',
          'request.invalid_fields': ['/topic'],
        })

        return status(422, {
          error: { code: 'reserved_topic', message: reservedTopicMessages[body.topic] },
        })
      }

      const id = crypto.randomUUID()
      counters.accepted += 1

      // Everything a record about this Notification says. Never its text: a Log is for agents,
      // and the text is for the Recipient alone.
      const notificationLogger = logger.child({
        'http.route': httpRoute,
        'notification.id': id,
        'notification.source': body.source,
        'notification.level': body.level,
        'notification.topic': body.topic,
      })

      if (deprecated) {
        logger.warn('Deprecated route used.', {
          'http.route': httpRoute,
          'notification.source': body.source,
        })
      }

      try {
        const delivered = await deliver(body)

        counters.delivered += 1

        if (delivered.rerouted !== undefined) {
          counters.rerouted += 1
        }

        notificationLogger.info('Notification delivered.', {
          'delivery.delivered_to': delivered.deliveredTo,
          'delivery.rerouted_from': delivered.rerouted?.from,
          'delivery.rerouted_reasons': delivered.rerouted?.reasons,
        })

        return {
          id,
          source: body.source,
          level: body.level,
          status: 'delivered' as const,
          deliveredAt: new Date().toISOString(),
          deliveredTo: delivered.deliveredTo,
          ...(delivered.rerouted === undefined ? {} : { rerouted: delivered.rerouted }),
        }
      } catch (error) {
        counters.failed += 1
        notificationLogger.error('Delivery failed.', { error })

        return status(502, {
          error: { code: 'delivery_failed', message: describeFailure(error) },
        })
      }
    },
    { body: notificationBodySchema, detail },
  )
}

// `/messages` is the route's name from before Message was renamed Notification
// (ADR 6). It stays as a deprecated alias, and logs each use so the remaining
// Callers can be found before it is removed (ADR 7).
export function notificationsRoute(deliver: Deliver, counters: Counters, logger: Logger) {
  return new Elysia().use(deliveryRoute('/notifications', deliver, counters, logger)).use(
    deliveryRoute('/messages', deliver, counters, logger, {
      deprecated: true,
      description: 'Deprecated alias of POST /v1/notifications.',
    }),
  )
}
