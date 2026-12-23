import {
  withoutCloudLink,
  type DrawingDocument,
} from '../editor/document/drawing-document'
import type {
  ChangeResult,
  ProjectEntry,
  Seen,
} from '../persistence/project-storage'
import type { AutosaveEngine } from './autosave'
import type { DocumentBinding } from './document-binding'
import type { SaveQueue } from './save-queue'

const copyTitle = (title: string) => title + ' copy'

export type CopyOutcome =
  | 'copied'
  // The copy is stored, but its document is no longer open.
  | 'left'
  // A document that may be damaged is not stored.
  | 'damaged'

interface CopyEngine extends AutosaveEngine {
  becomeCopy(id: string, title: string): void
}

// Stores the open document as a new project and only then gives the document the new
// id. If storing fails, nothing has changed.
export function createCopier(deps: {
  engine(): CopyEngine | undefined
  binding(): DocumentBinding | undefined
  queue: SaveQueue
  revision(): number
  save(
    data: DrawingDocument,
    preview: string | undefined,
    seen: Seen | null,
  ): Promise<ChangeResult>
  // `current` tells whether the copy holds everything on screen.
  adopted(entry: ProjectEntry, current: boolean): void
}) {
  // A repeated attempt uses the same id, so an earlier one that did succeed cannot
  // leave a second copy.
  const copyIds = new WeakMap<DocumentBinding, string>()
  const running = new WeakMap<DocumentBinding, Promise<CopyOutcome>>()

  async function copy(
    engine: CopyEngine,
    binding: DocumentBinding,
  ): Promise<CopyOutcome> {
    const isOpen = () =>
      !engine.disposed && engine.session() === binding.session && binding.open
    async function idle() {
      while (isOpen() && !['idle', 'disposed'].includes(engine.state()))
        await engine.whenIdle()
    }

    await idle()
    if (!isOpen()) return 'left'
    // Checked in the same step that takes the snapshot, so a snapshot is never from
    // after the damage.
    if (engine.integrity() === 'suspect') return 'damaged'
    const id = copyIds.get(binding) ?? crypto.randomUUID()
    copyIds.set(binding, id)
    const document = withoutCloudLink(engine.serialize())
    const data = { ...document, id, title: copyTitle(document.title) }
    const preview = engine.preview()
    const revision = deps.revision()

    let entry!: ProjectEntry
    await deps.queue.enqueue({
      id,
      seq: deps.queue.nextSeq(),
      async write() {
        let result = await deps.save(data, preview, null)
        // Stored by an earlier attempt that had seemed to fail.
        if (result.kind === 'refused' && result.current)
          result = await deps.save(data, preview, result.current)
        if (result.kind === 'refused')
          throw new Error('The copy could not be stored.')
        entry = result.entry
      },
    })

    await idle()
    if (!isOpen()) return 'left'
    const current =
      deps.revision() === revision && engine.integrity() !== 'suspect'
    engine.becomeCopy(id, copyTitle(engine.meta()!.title))
    deps.adopted(entry, current)
    return 'copied'
  }

  return (): Promise<CopyOutcome> => {
    const engine = deps.engine()
    const binding = deps.binding()
    if (!engine || !binding) return Promise.resolve('left')
    const known = running.get(binding)
    if (known) return known
    const attempt = copy(engine, binding).finally(() => running.delete(binding))
    running.set(binding, attempt)
    return attempt
  }
}
