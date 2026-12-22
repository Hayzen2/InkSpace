/**
 * The one HTTP client for Inkspace API calls. Every real request goes through `apiRequest`: it adds the base
 * URL, a default timeout, cancellation and an optional bearer token, and turns every failure into `ApiError`.
 * No retries: a feature that needs a retry policy (for example background sync) owns it. Drawing and local saving never use this module.
 */

/** Default timeout for JSON requests. Long enough for a 25 MiB upload on a slow local link. */
export const API_TIMEOUT_MS = 15_000
/**
 * Timeout for the readiness check. The server gives up on each hung dependency after about 2 s, so even
 * with the database and storage both hanging it answers in about 4 s.
 */
export const READINESS_TIMEOUT_MS = 5_000

export type ApiErrorKind =
  'network' | 'timeout' | 'aborted' | 'http' | 'invalid-response'

export interface FieldError {
  field: string
  message: string
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  /** HTTP status for kinds `http` and `invalid-response`. */
  readonly status?: number
  /** The problem-details `code`, when the server sent one. */
  readonly code?: string
  /** From the problem body, or else the `X-Request-Id` response header. */
  readonly requestId?: string
  readonly fieldErrors?: FieldError[]
  /** The parsed JSON body of an `http` error, if it had one (problem details or any other JSON). */
  readonly body?: unknown

  constructor(
    kind: ApiErrorKind,
    message: string,
    details: {
      status?: number
      code?: string
      requestId?: string
      fieldErrors?: FieldError[]
      body?: unknown
      cause?: unknown
    } = {},
  ) {
    super(message, { cause: details.cause })
    this.name = 'ApiError'
    this.kind = kind
    this.status = details.status
    this.code = details.code
    this.requestId = details.requestId
    this.fieldErrors = details.fieldErrors
    this.body = details.body
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** Plain objects are sent as JSON; FormData, Blob and strings are sent as they are. */
  body?: BodyInit | object
  headers?: HeadersInit
  signal?: AbortSignal
  /** Defaults to API_TIMEOUT_MS. */
  timeoutMs?: number
  /** How to read a successful response. Defaults to `json` (an empty body gives `undefined`). */
  responseType?: 'json' | 'blob' | 'none'
}

/** The full URL for an API path. Base: `VITE_API_BASE_URL`, default `/api` (same origin, through the proxy). */
export function apiUrl(path: string): string {
  const base = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '')
  return base + (path.startsWith('/') ? path : '/' + path)
}

function isPlainObject(body: unknown): body is object {
  if (body === null || typeof body !== 'object') return false
  const proto = Object.getPrototypeOf(body)
  return proto === Object.prototype || proto === null || Array.isArray(body)
}

/** A signal that aborts on the caller's signal or after `timeoutMs`, and tells the two apart. */
function deadline(caller: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new DOMException('Request timed out', 'TimeoutError'))
  }, timeoutMs)
  const onAbort = () => controller.abort(caller?.reason)
  caller?.addEventListener('abort', onAbort, { once: true })
  return {
    signal: controller.signal,
    failure(cause: unknown): ApiError {
      if (caller?.aborted)
        return new ApiError('aborted', 'Request cancelled', { cause })
      if (timedOut)
        return new ApiError('timeout', 'Request timed out', { cause })
      return new ApiError('network', 'Network request failed', { cause })
    },
    dispose() {
      clearTimeout(timer)
      caller?.removeEventListener('abort', onAbort)
    },
  }
}

type ProblemBody = {
  title?: unknown
  detail?: unknown
  code?: unknown
  requestId?: unknown
  errors?: unknown
}

const text = (value: unknown) =>
  typeof value === 'string' && value ? value : undefined

async function httpError(response: Response): Promise<ApiError> {
  const headerId = response.headers.get('X-Request-Id') ?? undefined
  const fallback = `Request failed (${response.status})`
  let body: ProblemBody | undefined
  if (/json/i.test(response.headers.get('Content-Type') ?? '')) {
    body = (await response.json().catch(() => undefined)) as
      ProblemBody | undefined
  }
  if (!body || typeof body !== 'object')
    return new ApiError('http', fallback, {
      status: response.status,
      requestId: headerId,
    })
  const fieldErrors = Array.isArray(body.errors)
    ? body.errors
        .filter((e): e is FieldError => !!e && typeof e === 'object')
        .map((e) => ({ field: String(e.field), message: String(e.message) }))
    : undefined
  return new ApiError(
    'http',
    text(body.detail) ?? text(body.title) ?? fallback,
    {
      status: response.status,
      code: text(body.code),
      requestId: text(body.requestId) ?? headerId,
      fieldErrors,
      body,
    },
  )
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { signal: caller, timeoutMs = API_TIMEOUT_MS } = options
  if (caller?.aborted) throw new ApiError('aborted', 'Request cancelled')

  const headers = new Headers(options.headers)
  let body = options.body as BodyInit | undefined
  if (isPlainObject(options.body)) {
    body = JSON.stringify(options.body)
    headers.set('Content-Type', 'application/json')
  }

  const timer = deadline(caller, timeoutMs)
  try {
    let response: Response
    try {
      response = await fetch(apiUrl(path), {
        method: options.method ?? 'GET',
        headers,
        body,
        signal: timer.signal,
      })
    } catch (cause) {
      throw timer.failure(cause)
    }
    try {
      if (!response.ok) throw await httpError(response)
      if (response.status === 204 || options.responseType === 'none')
        return undefined as T
      if (options.responseType === 'blob') return (await response.blob()) as T
      const raw = await response.text()
      if (!raw) return undefined as T
      try {
        return JSON.parse(raw) as T
      } catch (cause) {
        throw new ApiError('invalid-response', 'Invalid response from server', {
          status: response.status,
          requestId: response.headers.get('X-Request-Id') ?? undefined,
          cause,
        })
      }
    } catch (cause) {
      if (cause instanceof ApiError) throw cause
      throw timer.failure(cause) // the body read was cut off
    }
  } finally {
    timer.dispose()
  }
}
