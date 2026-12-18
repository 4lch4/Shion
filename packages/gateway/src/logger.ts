import { createLogger, type Logger } from '@4lch4/logger'
import pkg from '../package.json'

// The Gateway's version goes on every record as `service.version`. The service name comes from
// OTEL_SERVICE_NAME, which the image sets, and the rest from the environment (docs/configuration.md).
export function createGatewayLogger(): Logger {
  return createLogger({ version: pkg.version })
}
