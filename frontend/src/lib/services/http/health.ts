import { ApiError, READINESS_TIMEOUT_MS, apiRequest } from '../../api/client'
import type { BackendStatus, HealthService } from '../contracts'

type ActuatorBody = { status?: unknown; components?: unknown }

/** Actuator's readiness JSON: a string `status` and no problem-details markers. */
function isActuator(body: unknown): body is ActuatorBody {
  if (!body || typeof body !== 'object') return false
  const value = body as Record<string, unknown>
  return (
    typeof value.status === 'string' &&
    !('code' in value) &&
    !('title' in value)
  )
}

/**
 * Real readiness adapter: GET /api/health/readiness with a 5 s timeout.
 * 200 + UP → available; 503 + Actuator body → degraded (server up, a dependency down); anything else
 * (network error, timeout, proxy 502/504, 500, non-Actuator body) → unavailable. Health and proxy responses
 * are never read as problem details.
 */
export const httpHealth: HealthService = {
  async readiness(signal) {
    try {
      const body = await apiRequest<unknown>('/health/readiness', {
        signal,
        timeoutMs: READINESS_TIMEOUT_MS,
      })
      return isActuator(body) && body.status === 'UP'
        ? 'available'
        : 'unavailable'
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.kind === 'aborted')
          throw new DOMException('Readiness check cancelled', 'AbortError')
        if (e.kind === 'http' && e.status === 503 && isActuator(e.body))
          return 'degraded'
      }
      return 'unavailable' satisfies BackendStatus
    }
  },
}
