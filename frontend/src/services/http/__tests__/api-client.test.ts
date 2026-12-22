import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API_TIMEOUT_MS, ApiError, apiRequest, apiUrl } from '../api-client'

const fetchMock = vi.fn<typeof fetch>()

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError)
    return e as ApiError
  }
  throw new Error('expected the request to fail')
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('apiRequest', () => {
  it('returns parsed JSON for 200 under the /api base', async () => {
    fetchMock.mockResolvedValue(json({ ok: true }))
    await expect(apiRequest('/things')).resolves.toEqual({ ok: true })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/things')
  })

  it('returns undefined for 204 without a body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(apiRequest('/things/1', { method: 'DELETE' })).resolves.toBe(
      undefined,
    )
  })

  it('returns a Blob for blob responses', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([80, 75, 3, 4]), {
        headers: { 'Content-Type': 'application/zip' },
      }),
    )
    const blob = await apiRequest<Blob>('/f', { responseType: 'blob' })
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.size).toBe(4)
  })

  it('sends plain objects as JSON', async () => {
    fetchMock.mockResolvedValue(json({}))
    await apiRequest('/x', { method: 'POST', body: { a: 1 } })
    const init = fetchMock.mock.calls[0][1]!
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"a":1}')
    expect(new Headers(init.headers).get('Content-Type')).toBe(
      'application/json',
    )
  })

  it('passes FormData through untouched', async () => {
    fetchMock.mockResolvedValue(json({}))
    const form = new FormData()
    form.set('title', 't')
    await apiRequest('/x', { method: 'POST', body: form })
    const init = fetchMock.mock.calls[0][1]!
    expect(init.body).toBe(form)
    expect(new Headers(init.headers).has('Content-Type')).toBe(false)
  })

  it('maps a problem+json error, including field errors and code', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          type: 'about:blank',
          title: 'Bad Request',
          status: 400,
          detail: 'Request validation failed',
          code: 'VALIDATION_FAILED',
          requestId: 'req-body',
          errors: [{ field: 'email', message: 'must be a well-formed email' }],
        }),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/problem+json',
            'X-Request-Id': 'req-header',
          },
        },
      ),
    )
    const error = await failure(apiRequest('/x'))
    expect(error.kind).toBe('http')
    expect(error.status).toBe(400)
    expect(error.code).toBe('VALIDATION_FAILED')
    expect(error.message).toBe('Request validation failed')
    expect(error.requestId).toBe('req-body')
    expect(error.fieldErrors).toEqual([
      { field: 'email', message: 'must be a well-formed email' },
    ])
  })

  it('reads the request id from the header when the body has none', async () => {
    fetchMock.mockResolvedValue(
      json({ title: 'Conflict', status: 409 }, 409, { 'X-Request-Id': 'h-1' }),
    )
    const error = await failure(apiRequest('/x'))
    expect(error.requestId).toBe('h-1')
    expect(error.message).toBe('Conflict')
  })

  it('keeps the parsed JSON body of an error for callers that need it', async () => {
    fetchMock.mockResolvedValue(
      json({ status: 'DOWN', components: { db: { status: 'UP' } } }, 503),
    )
    const error = await failure(apiRequest('/health/readiness'))
    expect(error.status).toBe(503)
    expect(error.body).toEqual({
      status: 'DOWN',
      components: { db: { status: 'UP' } },
    })
  })

  it('maps a non-JSON error to a generic message', async () => {
    fetchMock.mockResolvedValue(
      new Response('<html>Bad Gateway</html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      }),
    )
    const error = await failure(apiRequest('/x'))
    expect(error.kind).toBe('http')
    expect(error.status).toBe(502)
    expect(error.message).toBe('Request failed (502)')
    expect(error.code).toBeUndefined()
    expect(error.body).toBeUndefined()
  })

  it('maps a fetch rejection to kind network', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const error = await failure(apiRequest('/x'))
    expect(error.kind).toBe('network')
    expect(error.status).toBeUndefined()
  })

  it('maps invalid JSON on a 2xx response to kind invalid-response', async () => {
    fetchMock.mockResolvedValue(
      new Response('{not json', {
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const error = await failure(apiRequest('/x'))
    expect(error.kind).toBe('invalid-response')
    expect(error.status).toBe(200)
  })

  it('times out with kind timeout after the default timeout', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(init.signal!.reason),
          )
        }),
    )
    const pending = failure(apiRequest('/slow'))
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS - 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    const error = await pending
    expect(error.kind).toBe('timeout')
  })

  it('honours a per-request timeout', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(init.signal!.reason),
          )
        }),
    )
    const pending = failure(apiRequest('/slow', { timeoutMs: 50 }))
    await vi.advanceTimersByTimeAsync(50)
    expect((await pending).kind).toBe('timeout')
  })

  it('maps a caller abort to kind aborted', async () => {
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
        }),
    )
    const controller = new AbortController()
    const pending = failure(apiRequest('/x', { signal: controller.signal }))
    controller.abort()
    expect((await pending).kind).toBe('aborted')
  })

  it('fails immediately with kind aborted when the signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const error = await failure(apiRequest('/x', { signal: controller.signal }))
    expect(error.kind).toBe('aborted')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('works without AbortSignal.any and AbortSignal.timeout', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'AbortSignal',
      Object.assign(function () {}, { prototype: AbortSignal.prototype }),
    )
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
        }),
    )
    const timedOut = failure(apiRequest('/slow', { timeoutMs: 10 }))
    await vi.advanceTimersByTimeAsync(10)
    expect((await timedOut).kind).toBe('timeout')

    const controller = new AbortController()
    const aborted = failure(apiRequest('/x', { signal: controller.signal }))
    controller.abort()
    expect((await aborted).kind).toBe('aborted')
  })

  it('sends the headers it is given and adds no credentials of its own', async () => {
    fetchMock.mockImplementation(async () => json({}))
    await apiRequest('/x')
    expect(
      new Headers(fetchMock.mock.calls[0][1]!.headers).has('Authorization'),
    ).toBe(false)
    await apiRequest('/x', { headers: { Authorization: 'Bearer tok' } })
    expect(
      new Headers(fetchMock.mock.calls[1][1]!.headers).get('Authorization'),
    ).toBe('Bearer tok')
  })
})

describe('apiUrl', () => {
  it('defaults to /api', () => {
    expect(apiUrl('/health/readiness')).toBe('/api/health/readiness')
  })

  it('honours VITE_API_BASE_URL without doubling slashes', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8080/api/')
    expect(apiUrl('/projects')).toBe('http://localhost:8080/api/projects')
  })
})
