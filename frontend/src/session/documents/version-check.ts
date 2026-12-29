import type { ProjectEntry } from '../../persistence/storage/project-storage'
import { noteOwner, stillOwned } from './document-owner'
import { applyStoredVersion } from './stored-version'
import type { WorkspaceDocument } from './workspace-document'

// Looks whether another tab changed or deleted the project of an open document. It
// only marks the document; what happens next is up to the user.
export function createVersionCheck(deps: {
  read(id: string): Promise<ProjectEntry | null>
  // Resolves when no save, rename or deletion of this tab is waiting or running.
  writesEnded(id: string): Promise<void>
  isWriting(id: string): boolean
  isHidden(): boolean
  // Called once for each change that is found.
  marked(document: WorkspaceDocument): void
}) {
  // Documents to look at again, because of a message during a read or while the page
  // was hidden.
  const waiting = new Set<WorkspaceDocument>()
  const reading = new Set<WorkspaceDocument>()

  async function look(document: WorkspaceDocument) {
    const { binding } = document
    const id = binding.projectId
    await deps.writesEnded(id)
    const owner = noteOwner(document)
    const known = binding.seen?.revision
    if (!stillOwned(owner) || !known || deps.isWriting(id)) return
    const entry = await deps.read(id)
    const isNews =
      !binding.refused || binding.current?.revision !== entry?.revision
    if (
      stillOwned(owner) &&
      document.binding.projectId === id &&
      binding.seen?.revision === known &&
      !deps.isWriting(id) &&
      applyStoredVersion(owner.binding, entry)
    ) {
      document.stopSaving()
      if (isNews) deps.marked(document)
    }
  }

  async function check(document: WorkspaceDocument) {
    if (deps.isHidden() || reading.has(document))
      return void waiting.add(document)
    reading.add(document)
    try {
      await look(document)
    } catch (error) {
      // The next save compares anyway.
      console.warn('Inkspace could not look at a stored project.', error)
    } finally {
      reading.delete(document)
    }
    if (waiting.delete(document)) void check(document)
  }

  return {
    // Not awaited by callers: storage may be silent.
    check: (document: WorkspaceDocument) => void check(document),
    pageShown() {
      const documents = [...waiting]
      waiting.clear()
      for (const document of documents) void check(document)
    },
  }
}
