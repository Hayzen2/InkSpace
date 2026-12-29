import type {
  ChangeResult,
  ProjectContent,
  ProjectEntry,
  Seen,
} from '../../persistence/storage/project-storage'
import { watchAnswer } from '../documents/document-binding'
import {
  noteOwner,
  sameContent,
  stillOwned,
  type Owner,
} from '../documents/document-owner'
import type { OwnWrites } from './own-writes'
import { applyStoredVersion } from '../documents/stored-version'
import type { Workspace } from '../documents/workspace'
import type { WorkspaceDocument } from '../documents/workspace-document'

// Renaming and deleting stored projects that may be open in this tab. Call these
// only in the turn of the project, so none of its saves runs meanwhile.
export function createLibraryChanges<Content = ProjectContent>(deps: {
  byProject: Workspace['byProject']
  // Throws and closes nothing when the neighbour cannot be shown.
  close(document: WorkspaceDocument): void
  ownWrites: OwnWrites
  save(content: Content, seen: Seen): Promise<ChangeResult>
  remove(seen: Seen): Promise<ChangeResult>
}) {
  const { byProject, ownWrites } = deps

  // The document stays open with its work.
  function markIfOpen(id: string, stored: ProjectEntry | null) {
    const document = byProject(id)
    if (document && applyStoredVersion(document.binding, stored))
      document.stopSaving()
  }

  // An open document shows when storage is silent.
  const watched = (id: string, change: Promise<ChangeResult>) =>
    watchAnswer(byProject(id)?.binding, change)

  return {
    markIfOpen,

    // Whether the stored project is the one the user saw, or only writes of this tab
    // came since.
    isKnown: (seen: Seen | null, stored: ProjectEntry) =>
      !!seen &&
      (stored.revision === seen.revision ||
        ownWrites.ledTo(stored.id, seen.revision, stored.revision)),

    // Which version may be deleted: the one the user saw, or a later save of exactly
    // the content the user decided about.
    deletable(seen: Seen, owner: Owner | undefined): Seen {
      const revision = owner?.binding.seen?.revision
      return revision !== undefined &&
        ownWrites.storedExactly(seen.id, seen.revision, revision, owner!)
        ? { id: seen.id, revision }
        : seen
    },

    async rename(seen: Seen, content: Content): Promise<ChangeResult> {
      const document = byProject(seen.id)
      const owner = document && noteOwner(document)
      const result = await watched(seen.id, deps.save(content, seen))
      if (result.kind === 'refused') {
        markIfOpen(seen.id, result.current)
        return result
      }
      const { entry } = result
      ownWrites.confirmed(seen.id, seen.revision, entry.revision)
      if (!document || !stillOwned(owner!)) return result
      const { binding } = document
      if (!binding.refused && binding.seen?.revision === seen.revision)
        document.adoptRename(entry)
      // The document holds another version than the one that was renamed.
      else markIfOpen(seen.id, entry)
      return result
    },

    // Closes only what the user decided about. Everything else stays open, marked as
    // deleted.
    async remove(seen: Seen, owner: Owner | undefined): Promise<ChangeResult> {
      const result = await watched(seen.id, deps.remove(seen))
      if (result.kind === 'refused') {
        markIfOpen(seen.id, result.current)
        return result
      }
      const document = byProject(seen.id)
      if (!document) return result
      // A stroke or undo that still runs is a change, too.
      if (
        owner?.document === document &&
        sameContent(owner) &&
        !document.editor.busy
      )
        try {
          deps.close(document)
          return result
        } catch (error) {
          console.warn('Inkspace could not show another document.', error)
        }
      markIfOpen(seen.id, null)
      return result
    },
  }
}
