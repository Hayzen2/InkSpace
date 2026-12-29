import type { EngineDocument } from '../../editor/engine/engine-document'
import type { DocumentBinding } from './document-binding'

// The storage state of one open document.
export interface SavedDocument {
  readonly editor: Pick<
    EngineDocument,
    | 'session'
    | 'closed'
    | 'busy'
    | 'integrity'
    | 'whenIdle'
    | 'meta'
    | 'serialize'
    | 'preview'
    | 'becomeCopy'
  >
  // Replaced when the document continues as a copy.
  binding: DocumentBinding
  // Counts the changes of the content.
  revision: number
  // Has changes that are not confirmed as stored.
  dirty: boolean
  progress: string
  // Why the last save failed.
  failure: string
}

// What an operation started with. Its result may only take effect while this still
// fits: the document can be closed, replaced or turned into a copy meanwhile.
export interface Owner {
  readonly document: SavedDocument
  readonly session: number
  readonly binding: DocumentBinding
  readonly revision: number
}

export const noteOwner = (document: SavedDocument): Owner => ({
  document,
  session: document.editor.session,
  binding: document.binding,
  revision: document.revision,
})

export const stillOwned = ({ document, session, binding }: Owner) =>
  !document.editor.closed &&
  document.editor.session === session &&
  document.binding === binding &&
  binding.open

export const sameContent = (owner: Owner) =>
  stillOwned(owner) && owner.document.revision === owner.revision
