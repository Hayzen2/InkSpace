/**
 * Prototype HTTP adapters for the existing auth and project API, on the shared client.
 * NOT SELECTED: services/index.ts uses the mock adapters until real sign-in and cloud saving are built on
 * redefined contracts. Kept, with tests, so that work starts from calls known to match the API.
 */
import { apiRequest } from '../../api/client'

export type CloudProject = {
  id: string
  title: string
  sizeBytes: number
  updatedAt: string
}
export type AuthResponse = { accessToken: string; email: string }

let accessToken: string | null = sessionStorage.getItem('inkspace-token')

// Only project calls carry the token. Readiness and sign-in must never send it: Spring rejects an expired
// token even on public paths, which would make a reachable server look unavailable.
function authorized(): HeadersInit {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
}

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
export function currentSessionEmail() {
  return accessToken ? sessionStorage.getItem('inkspace-email') : null
}

export async function authenticate(
  mode: 'login' | 'register',
  email: string,
  password: string,
) {
  return apiRequest<AuthResponse>(`/auth/${mode}`, {
    method: 'POST',
    body: { email, password },
  })
}
export function cloudProjects() {
  return apiRequest<CloudProject[]>('/projects', { headers: authorized() })
}
export function downloadCloud(id: string) {
  return apiRequest<Blob>(`/projects/${encodeURIComponent(id)}/file`, {
    responseType: 'blob',
    headers: authorized(),
  })
}
export function uploadCloud(title: string, file: Blob, id?: string) {
  const form = new FormData()
  form.set('title', title)
  form.set('file', file, 'artwork.inkproj')
  return apiRequest<CloudProject>(
    id ? `/projects/${encodeURIComponent(id)}` : '/projects',
    { method: id ? 'PUT' : 'POST', body: form, headers: authorized() },
  )
}
export function deleteCloud(id: string) {
  return apiRequest<void>(`/projects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authorized(),
  })
}
