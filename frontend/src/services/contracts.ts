import type { DrawingDocument } from '../editor/document/drawing-document'
import type { LocalProject } from '../persistence/project-storage'

export type Item = Omit<LocalProject, 'file'> & {
  file?: Blob
  source: 'Local' | 'Sample' | 'Mock cloud'
  author?: string
}

// Whether the server can be reached. It never means that cloud saving is active.
export type BackendStatus = 'available' | 'degraded' | 'unavailable'

export interface HealthService {
  // Rejects only with an AbortError, when the caller aborts.
  readiness(signal?: AbortSignal): Promise<BackendStatus>
}

// The account and cloud contracts have only what the mock interface needs.
export interface AuthService {
  login(email: string, register: boolean): Promise<string>
  logout(): void
}

// Opens local and sample items as well as mock cloud ones.
export interface ProjectService {
  list(account: string): Promise<Item[]>
  open(item: Item): Promise<DrawingDocument>
}

export interface SyncService {
  upload(
    item: LocalProject,
    replace: boolean,
  ): Promise<'Pending' | 'Conflict' | 'Simulated'>
}

export interface CloudServices {
  auth: AuthService
  projects: ProjectService
  sync: SyncService
}
