/**
 * Service contracts. Components and stores depend on these types and on `services` from `./index`,
 * never on an adapter module. AuthService, ProjectService and SyncService keep the shapes the mock UI needs
 * today; they will be redefined when real account and cloud adapters replace the mocks.
 */
import type { DrawingDocument } from '../editor/document/drawing-document'
import type { LocalProject } from '../persistence/project-storage'

export type Item = Omit<LocalProject, 'file'> & {
  file?: Blob
  source: 'Local' | 'Sample' | 'Mock cloud'
  author?: string
}

/** Server reachability as the readiness check sees it. Never implies that real cloud saving is active. */
export type BackendStatus = 'available' | 'degraded' | 'unavailable'

export interface HealthService {
  /** Resolves with a status and never rejects, except with an AbortError when the caller aborts. */
  readiness(signal?: AbortSignal): Promise<BackendStatus>
}

export interface AuthService {
  login(email: string, register: boolean): Promise<string>
  logout(): void
}

/** Opens local, sample and mock cloud items. The local and sample branches belong to the project library later. */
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
