import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { READINESS_TIMEOUT_MS } from '../../api/client'
import { httpHealth } from './health'

const fetchMock = vi.fn<typeof fetch>()
const actuator = (status: string, code: number) =>
  new Response(
    JSON.stringify({ status, components: { db: { status: 'UP' } } }),
    {
      status: code,
      headers: {
        'Content-Type': 'application/vnd.spring-boot.actuator.v3+json',
      },
    },
  )
const hang: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) =>
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('Aborted', 'AbortError')),
    ),
  )

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('httpHealth.readiness', () => {
  it('calls GET /api/health/readiness', async () => {
    fetchMock.mockResolvedValue(actuator('UP', 200))
    await httpHealth.readiness()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/health/readiness')
    expect(fetchMock.mock.calls[0][1]?.method).toBe('GET')
  })

  it('maps 200 with UP to available', async () => {
    fetchMock.mockResolvedValue(actuator('UP', 200))
    await expect(httpHealth.readiness()).resolves.toBe('available')
  })

  it('maps 503 with an Actuator body to degraded', async () => {
    fetchMock.mockResolvedValue(actuator('DOWN', 503))
    await expect(httpHealth.readiness()).resolves.toBe('degraded')
  })

  it('maps a 503 that is not an Actuator body to unavailable', async () => {
    fetchMock.mockResolvedValue(
      new Response('Service Unavailable', {
        status: 503,
        headers: { 'Content-Type': 'text/plain' },
      }),
    )
    await expect(httpHealth.readiness()).resolves.toBe('unavailable')
  })

  it('does not treat a problem-details 503 as readiness', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 503,
          title: 'Service Unavailable',
          code: 'X',
        }),
        {
          status: 503,
          headers: { 'Content-Type': 'application/problem+json' },
        },
      ),
    )
    await expect(httpHealth.readiness()).resolves.toBe('unavailable')
  })

  it.each([502, 504, 500])(
    'maps a proxy or server %i to unavailable',
    async (code) => {
      fetchMock.mockResolvedValue(
        new Response('<html>Bad Gateway</html>', {
          status: code,
          headers: { 'Content-Type': 'text/html' },
        }),
      )
      await expect(httpHealth.readiness()).resolves.toBe('unavailable')
    },
  )

  it('maps a 200 that is not UP to unavailable', async () => {
    fetchMock.mockResolvedValue(
      new Response('<html>index</html>', {
        headers: { 'Content-Type': 'text/html' },
      }),
    )
    await expect(httpHealth.readiness()).resolves.toBe('unavailable')
  })

  it('maps a network error to unavailable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(httpHealth.readiness()).resolves.toBe('unavailable')
  })

  it('maps a timeout after READINESS_TIMEOUT_MS to unavailable', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(hang)
    const result = httpHealth.readiness()
    await vi.advanceTimersByTimeAsync(READINESS_TIMEOUT_MS)
    await expect(result).resolves.toBe('unavailable')
    expect(READINESS_TIMEOUT_MS).toBe(5000)
  })

  it('rejects with an AbortError when the caller aborts', async () => {
    fetchMock.mockImplementation(hang)
    const controller = new AbortController()
    const result = httpHealth.readiness(controller.signal)
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  })
})
