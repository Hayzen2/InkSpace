import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

type CloudModule = typeof import('./cloud')
const fetchMock = vi.fn<typeof fetch>()
const store = new Map<string, string>()
let cloud: CloudModule

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const fakeSessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}

beforeAll(async () => {
  vi.stubGlobal('sessionStorage', fakeSessionStorage)
  cloud = await import('./cloud')
})
beforeEach(() => {
  vi.stubGlobal('sessionStorage', fakeSessionStorage)
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () => ok({}))
  vi.stubGlobal('fetch', fetchMock)
  cloud.setSession(null)
})
afterEach(() => vi.unstubAllGlobals())

const call = (i = 0) => {
  const [url, init] = fetchMock.mock.calls[i]
  return { url, init: init!, headers: new Headers(init!.headers) }
}

describe('cloud prototype adapter (not selected yet)', () => {
  it('authenticates with POST /api/auth/{mode} and a JSON body', async () => {
    fetchMock.mockResolvedValue(
      ok({ accessToken: 't', email: 'a@example.com' }),
    )
    await expect(
      cloud.authenticate('register', 'a@example.com', 'secret-123'),
    ).resolves.toEqual({ accessToken: 't', email: 'a@example.com' })
    const { url, init, headers } = call()
    expect(url).toBe('/api/auth/register')
    expect(init.method).toBe('POST')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(JSON.parse(String(init.body))).toEqual({
      email: 'a@example.com',
      password: 'secret-123',
    })
    expect(headers.has('Authorization')).toBe(false)
  })

  it('keeps the session in sessionStorage and sends the bearer token', async () => {
    cloud.setSession({ accessToken: 'tok-1', email: 'a@example.com' })
    expect(store.get('inkspace-token')).toBe('tok-1')
    expect(cloud.currentSessionEmail()).toBe('a@example.com')
    await cloud.cloudProjects()
    const { url, init, headers } = call()
    expect(url).toBe('/api/projects')
    expect(init.method).toBe('GET')
    expect(headers.get('Authorization')).toBe('Bearer tok-1')
    cloud.setSession(null)
    expect(store.has('inkspace-token')).toBe(false)
    expect(cloud.currentSessionEmail()).toBeNull()
  })

  it('downloads a project file as a Blob', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([80, 75, 3, 4]), {
        headers: { 'Content-Type': 'application/zip' },
      }),
    )
    const blob = await cloud.downloadCloud('a/b')
    expect(blob).toBeInstanceOf(Blob)
    expect(call().url).toBe('/api/projects/a%2Fb/file')
  })

  it('never adds its token to other API calls, such as the readiness check', async () => {
    cloud.setSession({ accessToken: 'tok-1', email: 'a@example.com' })
    const { apiRequest } = await import('../../api/client')
    await apiRequest('/health/readiness')
    expect(call().headers.has('Authorization')).toBe(false)
  })

  it('does not send a token when signing in', async () => {
    cloud.setSession({ accessToken: 'tok-1', email: 'a@example.com' })
    await cloud.authenticate('login', 'a@example.com', 'x')
    expect(call().headers.has('Authorization')).toBe(false)
  })

  it('creates with POST and replaces with PUT, sending title and file fields', async () => {
    const file = new Blob(['PK'])
    await cloud.uploadCloud('Title', file)
    await cloud.uploadCloud('Renamed', file, 'id-1')
    const create = call(0)
    expect(create.url).toBe('/api/projects')
    expect(create.init.method).toBe('POST')
    const form = create.init.body as FormData
    expect(form.get('title')).toBe('Title')
    expect((form.get('file') as File).name).toBe('artwork.inkproj')
    expect(create.headers.has('Content-Type')).toBe(false)
    const replace = call(1)
    expect(replace.url).toBe('/api/projects/id-1')
    expect(replace.init.method).toBe('PUT')
    expect((replace.init.body as FormData).get('title')).toBe('Renamed')
  })

  it('deletes with DELETE', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(cloud.deleteCloud('id-1')).resolves.toBeUndefined()
    expect(call().url).toBe('/api/projects/id-1')
    expect(call().init.method).toBe('DELETE')
  })

  it('surfaces the problem detail as the error message', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 409,
          title: 'Conflict',
          detail: 'Email already registered',
        }),
        {
          status: 409,
          headers: { 'Content-Type': 'application/problem+json' },
        },
      ),
    )
    await expect(
      cloud.authenticate('register', 'a@example.com', 'x'),
    ).rejects.toThrow('Email already registered')
  })
})
