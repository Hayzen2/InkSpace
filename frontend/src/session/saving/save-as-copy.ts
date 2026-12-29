import {
  withoutCloudLink,
  type DrawingDocument,
} from '../../editor/document/drawing-document'
import type {
  ChangeResult,
  ProjectEntry,
  Seen,
} from '../../persistence/storage/project-storage'
import { imagesOf } from './autosave'
import type { DocumentBinding } from '../documents/document-binding'
import {
  noteOwner,
  sameContent,
  stillOwned,
  type SavedDocument,
} from '../documents/document-owner'
import type { SavePreparation } from './save-preparation'
import type { SaveQueue } from './save-queue'

const copyTitle = (title: string) => title + ' copy'

export type CopyOutcome =
  | 'copied'
  // The document was closed or replaced. A copy may be stored, but nothing shows it.
  | 'left'
  // A document that may be damaged is not stored.
  | 'damaged'

// Stores a document as a new project and only then gives the document the new id. If
// storing fails, nothing has changed.
export function createCopier<Content>(
  document: SavedDocument,
  deps: {
    queue: SaveQueue
    preparation: SavePreparation
    pack(data: DrawingDocument, preview: string | undefined): Promise<Content>
    save(content: Content, seen: Seen | null): Promise<ChangeResult>
    // `current` tells whether the copy holds everything on screen.
    adopted(entry: ProjectEntry, current: boolean): void
  },
) {
  const { editor } = document
  // A repeated attempt uses the same id, so an earlier one that did succeed cannot
  // leave a second copy.
  const copyIds = new WeakMap<DocumentBinding, string>()
  let running: { binding: DocumentBinding; done: Promise<CopyOutcome> } | null =
    null
  let images: string[] = []

  async function copy(binding: DocumentBinding): Promise<CopyOutcome> {
    const started = noteOwner(document)
    const id = copyIds.get(binding) ?? crypto.randomUUID()
    copyIds.set(binding, id)

    async function prepare() {
      for (;;) {
        const prepared = await deps.preparation.run(async () => {
          if (!stillOwned(started)) return 'left'
          if (editor.busy) return 'busy'
          // Checked in the same step that takes the snapshot, so a snapshot is never
          // from after the damage.
          if (editor.integrity === 'suspect') return 'damaged'
          const owner = noteOwner(document)
          const original = withoutCloudLink(editor.serialize())
          const data = { ...original, id, title: copyTitle(original.title) }
          images = imagesOf(data)
          try {
            return { owner, content: await deps.pack(data, editor.preview()) }
          } finally {
            images = []
          }
        })
        if (prepared !== 'busy') return prepared
        await editor.whenIdle()
      }
    }

    const stored = await deps.queue.inTurn(id, async () => {
      const prepared = await prepare()
      if (typeof prepared === 'string') return prepared
      if (!stillOwned(started)) return 'left'
      const { owner, content } = prepared
      let result = await deps.save(content, null)
      // Stored by an earlier attempt that had seemed to fail.
      if (result.kind === 'refused' && result.current)
        result = await deps.save(content, result.current)
      if (result.kind === 'refused')
        throw new Error('The copy could not be stored.')
      return { owner, entry: result.entry }
    })
    if (typeof stored === 'string') return stored

    await editor.whenIdle()
    if (!stillOwned(started)) return 'left'
    const current = sameContent(stored.owner) && editor.integrity !== 'suspect'
    editor.becomeCopy(id, copyTitle(editor.meta().title))
    deps.adopted(stored.entry, current)
    return 'copied'
  }

  return {
    copy(): Promise<CopyOutcome> {
      const { binding } = document
      if (!binding.open || editor.closed) return Promise.resolve('left')
      if (running?.binding === binding) return running.done
      const attempt = { binding, done: copy(binding) }
      running = attempt
      const ended = () => {
        if (running === attempt) running = null
      }
      attempt.done.then(ended, ended)
      return attempt.done
    },
    get pending() {
      return !!running
    },
    async settled() {
      while (running)
        await running.done.then(
          () => {},
          () => {},
        )
    },
    snapshotImages: () => images,
  }
}
