import type { ProjectEntry } from '../../persistence/storage/project-storage'
import type { DocumentBinding } from './document-binding'

// What storage says about the project of an open document. `entry` is null when the
// project is gone. Only a confirmed write of this tab changes the known revision, so
// it stays as it is and saves keep being refused.
export function applyStoredVersion(
  binding: DocumentBinding,
  entry: ProjectEntry | null,
) {
  // A project that was never stored is not missing.
  if (!binding.seen || entry?.revision === binding.seen.revision) return false
  binding.current = entry
  binding.refused = true
  return true
}
