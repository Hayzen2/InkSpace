import { ApiError, READINESS_TIMEOUT_MS, apiRequest } from './api-client'
import type { BackendStatus, HealthService } from '../contracts'

type HealthReport = { status?: unknown; components?: unknown }

// Tells a health report from an API error, which can also have a `status`.
function isHealthReport(body: unknown): body is HealthReport {
  if (!body || typeof body !== 'object') return false
  const value = body as Record<string, unknown>
  return (
    typeof value.status === 'string' &&
    !('code' in value) &&
    !('title' in value)
  )
}

// Status 503 with a health report means the server runs but a dependency is down.
// Without a report the answer may come from a proxy, so the server is unavailable.
export const httpHealth: HealthService = {
  async readiness(signal) {
    try {
      const body = await apiRequest<unknown>('/health/readiness', {
        signal,
        timeoutMs: READINESS_TIMEOUT_MS,
      })
      return isHealthReport(body) && body.status === 'UP'
        ? 'available'
        : 'unavailable'
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.kind === 'aborted')
          throw new DOMException('Readiness check cancelled', 'AbortError')
        if (e.kind === 'http' && e.status === 503 && isHealthReport(e.body))
          return 'degraded'
      }
      return 'unavailable' satisfies BackendStatus
    }
  },
}
