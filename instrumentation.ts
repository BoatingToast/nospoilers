import type { Instrumentation } from 'next'

export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  // Log the route template and error category without request headers, bodies,
  // URL query parameters, database connection strings, or user identifiers.
  console.error(JSON.stringify({
    event: 'request_error',
    method: request.method,
    route: context.routePath,
    type: context.routeType,
    error: error instanceof Error ? error.name : 'UnknownError',
    digest: typeof error === 'object' && error !== null && 'digest' in error ? String(error.digest) : undefined,
  }))
}
