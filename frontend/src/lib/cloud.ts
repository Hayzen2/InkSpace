export type CloudProject = { id: string; title: string; sizeBytes: number; updatedAt: string }
export type AuthResponse = { accessToken: string; email: string }

let accessToken: string | null = sessionStorage.getItem('inkspace-token')

export function setSession(value: AuthResponse | null) {
  accessToken = value?.accessToken ?? null
  if (value) {
    sessionStorage.setItem('inkspace-token', value.accessToken)
    sessionStorage.setItem('inkspace-email', value.email)
  } else {
    sessionStorage.removeItem('inkspace-token')
    sessionStorage.removeItem('inkspace-email')
  }
}
export function currentSessionEmail() { return accessToken ? sessionStorage.getItem('inkspace-email') : null }

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  const response = await fetch(`/api${path}`, { ...options, headers })
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { detail?: string; message?: string }
    throw new Error(error.detail || error.message || `Request failed (${response.status})`)
  }
  if (response.status === 204) return undefined as T
  return (response.headers.get('content-type')?.includes('application/zip') ? response.blob() : response.json()) as Promise<T>
}

export async function authenticate(mode: 'login' | 'register', email: string, password: string) {
  return request<AuthResponse>(`/auth/${mode}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
}
export function cloudProjects() { return request<CloudProject[]>('/projects') }
export function downloadCloud(id: string) { return request<Blob>(`/projects/${encodeURIComponent(id)}/file`) }
export function uploadCloud(title: string, file: Blob, id?: string) {
  const form = new FormData()
  form.set('title', title)
  form.set('file', file, 'artwork.inkproj')
  return request<CloudProject>(id ? `/projects/${encodeURIComponent(id)}` : '/projects', {
    method: id ? 'PUT' : 'POST', body: form,
  })
}
export function deleteCloud(id: string) {
  return request<void>(`/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
