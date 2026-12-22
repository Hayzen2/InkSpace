// Not used by the app yet: services/index.ts selects the mock adapters. Kept with
// tests, so real cloud saving can start from calls that match the API.
import { apiRequest } from './api-client'

export type CloudProject = {
  id: string
  title: string
  sizeBytes: number
  updatedAt: string
}
export type AuthResponse = { accessToken: string; email: string }

let accessToken: string | null = sessionStorage.getItem('inkspace-token')

// Only project calls carry the token. The server rejects an expired token even on
// public paths, which would make it look unavailable.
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
