import type {
  ChangeResult,
  ProjectEntry,
  Seen,
} from '../../persistence/storage/project-storage'
import type { Owner } from './document-owner'
import { ANSWER_LIMIT_MS } from '../saving/storage-answer'

// Links one document session to its stored project. Saves keep a reference to it, so
// they can never reach a project the document takes on later.
export interface DocumentBinding {
  readonly projectId: string
  readonly session: number
  // Null while the project was never stored. Only a confirmed write of this tab
  // changes it, so nothing learned about another tab can lead to an overwrite.
  seen: Seen | null
  // The stored project was changed or deleted elsewhere. Never goes back to false.
  refused: boolean
  // What was stored when that was noticed; null when the project was deleted.
  current: ProjectEntry | null
  // A write of this project has been waiting for storage longer than usual.
  unanswered: boolean
  // False once the document was closed or continues as another project. A write that
  // has started still ends.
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

// Several writes can be silent at once, such as a save and a copy.
const silentWrites = new WeakMap<DocumentBinding, number>()
function countSilent(binding: DocumentBinding, change: 1 | -1) {
  const count = (silentWrites.get(binding) ?? 0) + change
  silentWrites.set(binding, count)
  binding.unanswered = count > 0
}

// Shows on the document that storage does not respond, for as long as that lasts.
export async function watchAnswer<T>(
  binding: DocumentBinding | undefined,
  write: Promise<T>,
): Promise<T> {
  if (!binding) return write
  let silent = false
  const limit = setTimeout(() => {
    silent = true
    countSilent(binding, 1)
  }, ANSWER_LIMIT_MS)
  try {
    return await write
  } finally {
    clearTimeout(limit)
    if (silent) countSilent(binding, -1)
  }
}

// Writes on behalf of a binding. It reads `seen` when the write starts, not when it
// was asked for, because the write before it stores a new revision.
export function createBoundWriter<Content>(deps: {
  save(content: Content, seen: Seen | null): Promise<ChangeResult>
  confirmed?(owner: Owner, from: Seen | null, entry: ProjectEntry): void
  refused?(owner: Owner, content: Content): void
}) {
  return async (content: Content, owner: Owner) => {
    const { binding } = owner
    const from = binding.seen
    const result = await watchAnswer(binding, deps.save(content, from))
    if (result.kind === 'stored') {
      const { id, revision } = result.entry
      binding.seen = { id, revision }
      deps.confirmed?.(owner, from, result.entry)
    } else {
      binding.current = result.current
      binding.refused = true
      deps.refused?.(owner, content)
    }
  }
}
