import type { DrawingDocument } from '../editor/document/drawing-document'

// A project as the library shows it, without its file.
export interface Item {
  id: string
  title: string
  updatedAt: number
  preview?: string
  width?: number
  height?: number
  source: 'Local' | 'Sample' | 'Mock cloud'
  author?: string
  // The stored state a local item shows. Missing for a project of an earlier version
  // that could not be moved yet.
  revision?: string
  // Only uploads to the mock cloud, which exist nowhere else.
  file?: Blob
}

export interface CloudUpload {
  id: string
  title: string
  updatedAt: number
  file: Blob
  preview?: string
  width?: number
  height?: number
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

// Opens samples and mock cloud items. Local projects come from browser storage.
export interface ProjectService {
  list(account: string): Promise<Item[]>
  open(item: Item): Promise<DrawingDocument>
}

export interface SyncService {
  upload(
    item: CloudUpload,
    replace: boolean,
  ): Promise<'Pending' | 'Conflict' | 'Simulated'>
}

export interface CloudServices {
  auth: AuthService
  projects: ProjectService
  sync: SyncService
}
