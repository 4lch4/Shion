import { createHash, timingSafeEqual } from 'node:crypto'
import type { Logger } from '@4lch4/logger'

const bearerPrefix = 'Bearer '

export function digestToken(token: string): Uint8Array {
  return createHash('sha256').update(token, 'utf8').digest()
}

export function readBearerToken(request: Request): string | undefined {
  const header = request.headers.get('authorization')

  if (header === null || !header.startsWith(bearerPrefix)) {
    return undefined
  }

  const token = header.slice(bearerPrefix.length).trim()

  return token === '' ? undefined : token
}

export function tokensMatch(provided: string, expected: Uint8Array): boolean {
  return timingSafeEqual(createHash('sha256').update(provided, 'utf8').digest(), expected)
}

export function isAuthorized(request: Request, expected: Uint8Array): boolean {
  const provided = readBearerToken(request)

  return provided !== undefined && tokensMatch(provided, expected)
}

export function unauthorizedResponse(): Response {
  return new Response(
    JSON.stringify({
      error: { code: 'unauthorized', message: 'A valid API token is required.' },
    }),
    {
      headers: {
        'content-type': 'application/json',
        'www-authenticate': 'Bearer',
      },
      status: 401,
    },
  )
}

// The parts of Elysia's context the guard reads. `server` is null when a request is handed to the
// app directly, as the tests do, so the client's address is then left out of the record.
export interface GuardContext {
  request: Request
  route: string
  server: { requestIP(request: Request): { address: string } | null } | null
}

// Returns undefined for an authorized request and the 401 for any other, which it logs with the
// route and the client's address. Every Caller shares one token (#21), so a record can't say which
// Caller it was.
export function createBearerGuard(apiToken: string, logger: Logger) {
  const expected = digestToken(apiToken)

  return ({ request, route, server }: GuardContext): Response | undefined => {
    if (isAuthorized(request, expected)) {
      return undefined
    }

    logger.warn('Request unauthorized.', {
      'http.route': route,
      'client.address': server?.requestIP(request)?.address,
    })

    return unauthorizedResponse()
  }
}
