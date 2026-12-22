import type {
  ChangeResult,
  ProjectEntry,
  Seen,
} from '../persistence/project-storage'
import { ANSWER_LIMIT_MS } from './storage-answer'

// Links one document session to its stored project. Queued saves keep a reference to
// it, so they can never reach a project the document takes on later.
export interface DocumentBinding {
  readonly projectId: string
  readonly session: number
  // Null while the project was never stored.
  seen: Seen | null
  // The stored project was changed or deleted elsewhere. Never goes back to false.
  refused: boolean
  // What was stored when a save was refused; null when the project was deleted.
  current: ProjectEntry | null
  // A write has been waiting for storage longer than usual.
  unanswered: boolean
  // False once the document was left. Its waiting saves may still finish.
  open: boolean
}

export function bindDocument(
  projectId: string,
  session: number,
  stored: { id: string; revision: string } | null,
): DocumentBinding {
  return {
    projectId,
    session,
    seen: stored && { id: stored.id, revision: stored.revision },
    refused: false,
    current: null,
    unanswered: false,
    open: true,
  }
}

// Writes on behalf of a binding. It reads `seen` when the write starts, not when it
// was queued, because the save before it stores a new revision.
export function createBoundWriter<Content>(deps: {
  save(content: Content, seen: Seen | null): Promise<ChangeResult>
  stored?(entry: ProjectEntry): void
  refused?(binding: DocumentBinding): void
}) {
  return async (content: Content, binding: DocumentBinding) => {
    const limit = setTimeout(() => (binding.unanswered = true), ANSWER_LIMIT_MS)
    let result: ChangeResult
    try {
      result = await deps.save(content, binding.seen)
    } finally {
      clearTimeout(limit)
      binding.unanswered = false
    }
    if (result.kind === 'stored') {
      const { id, revision } = result.entry
      binding.seen = { id, revision }
      deps.stored?.(result.entry)
    } else {
      binding.current = result.current
      binding.refused = true
      deps.refused?.(binding)
    }
  }
}
