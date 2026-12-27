import type { Size } from '../editor/geometry'
import type { ProjectEntry, Seen } from '../persistence/project-storage'
import type { AutosaveEngine } from './autosave'
import type { DocumentBinding } from './document-binding'

// Stored pictures are rounded to whole pixels.
const ROUNDING = 1

// Whether a picture of any size has the shape of the canvas.
const hasShapeOf = (canvas: Size, picture: Size) =>
  Math.abs(picture.height - (picture.width * canvas.height) / canvas.width) <=
    ROUNDING ||
  Math.abs(picture.width - (picture.height * canvas.width) / canvas.height) <=
    ROUNDING

// The size of an image, or null when it cannot be shown.
export async function measureImage(url: string): Promise<Size | null> {
  const image = new Image()
  image.src = url
  try {
    await image.decode()
    return { width: image.naturalWidth, height: image.naturalHeight }
  } catch {
    return null
  }
}

// Makes the library picture of a project again when it is missing, does not load or
// has the wrong shape. The picture is taken from the document that was just opened, so
// it must never be stored for any other project or state.
export function createThumbnailRepair(deps: {
  engine(): AutosaveEngine | undefined
  binding(): DocumentBinding | undefined
  // Counts the changes of the open document.
  revision(): number
  isNewerDatabase(): boolean
  measure(url: string): Promise<Size | null>
  // Stores the picture only if the project still has this revision.
  store(seen: Seen, preview: string): Promise<unknown>
}) {
  async function repair(entry: ProjectEntry) {
    const engine = deps.engine()
    const binding = deps.binding()
    if (!engine || !binding) return
    const session = engine.session()
    const revision = deps.revision()
    // The project id alone would not do: a document can become a copy, and a project
    // can be opened twice.
    const isSame = () =>
      deps.binding() === binding &&
      binding.projectId === entry.id &&
      binding.open &&
      !binding.refused &&
      binding.seen?.revision === entry.revision &&
      !engine.disposed &&
      engine.session() === session &&
      engine.meta()?.id === entry.id &&
      deps.revision() === revision &&
      engine.integrity() !== 'suspect'
    if (!isSame()) return
    const canvas = engine.meta()!
    const picture = entry.preview ? await deps.measure(entry.preview) : null
    if (picture && hasShapeOf(canvas, picture)) return
    await engine.whenIdle()
    // Do not await between this check and taking the picture.
    if (deps.isNewerDatabase() || !isSame() || engine.state() !== 'idle') return
    const preview = engine.preview()
    if (!preview) return
    await deps.store({ id: entry.id, revision: entry.revision }, preview)
  }

  // Never rejects, because the library picture must not disturb the document.
  return async (entry: ProjectEntry) => {
    try {
      await repair(entry)
    } catch (error) {
      console.warn('Inkspace could not make a library picture again.', error)
    }
  }
}
