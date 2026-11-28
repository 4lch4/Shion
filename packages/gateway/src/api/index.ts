import { logger as defaultLogger, type Logger } from '@4lch4/logger'
import { openapi } from '@elysia/openapi'
import { Elysia } from 'elysia'
import pkg from '../../package.json'
import type { GatewayStatus } from '../bot'
import type { CategoryHealthProvider } from '../category'
import type { Deliver } from '../delivery'
import { createBearerGuard } from './auth'
import type { Counters } from './counters'
import { healthRoute } from './health'
import { notificationsRoute } from './notifications'
import { statusRoute } from './status'

export interface ApiOptions {
  deliver: Deliver
  gateway: GatewayStatus
  category: CategoryHealthProvider
  apiToken: string
  /** Where Deliveries and rejected requests are logged. Defaults to one built from the environment. */
  logger?: Logger
}

// The paths of the fields that failed validation, such as `/topic`. Never the values: they hold the
// request body, and with it the Notification's text.
function invalidFields(error: { readonly all: readonly { readonly path: string }[] }): string[] {
  return [...new Set(error.all.map(failure => failure.path))]
}

export function buildApi({
  deliver,
  gateway,
  category,
  apiToken,
  logger = defaultLogger,
}: ApiOptions) {
  const counters: Counters = { accepted: 0, delivered: 0, failed: 0, rerouted: 0 }

  return (
    new Elysia()
      .use(
        openapi({
          documentation: {
            info: {
              title: 'Shion',
              version: pkg.version,
              description:
                'Shion is my notification hub. Anything that can make an HTTP request hands it a Notification, and Shion delivers that Notification to a text channel in my Discord category, or to my DM when no channel can be used.',
            },
            components: {
              securitySchemes: {
                bearerAuth: { type: 'http', scheme: 'bearer' },
              },
            },
            security: [{ bearerAuth: [] }],
          },
          path: '/docs',
          provider: 'swagger-ui',
          specPath: '/docs/json',
        }),
      )
      // On the root rather than in the /v1 group, where Elysia runs an error hook twice. It returns
      // nothing, so Elysia still answers with its own 422.
      .onError(({ code, error, route }) => {
        if (code === 'VALIDATION') {
          logger.warn('Request rejected.', {
            'http.route': route,
            'http.response.status_code': 422,
            'error.type': 'validation',
            'request.invalid_fields': invalidFields(error),
          })
        }
      })
      .use(healthRoute(gateway))
      .group('/v1', v1 =>
        v1
          .onBeforeHandle(createBearerGuard(apiToken, logger))
          .use(notificationsRoute(deliver, counters, logger))
          .use(statusRoute(gateway, category, counters)),
      )
  )
}
