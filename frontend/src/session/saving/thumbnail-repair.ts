import type { Size } from '../../editor/geometry'
import type {
  ProjectEntry,
  Seen,
} from '../../persistence/storage/project-storage'
import {
  noteOwner,
  sameContent,
  type SavedDocument,
} from '../documents/document-owner'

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
// it must never be stored for any other project or state. Another document may be
// shown meanwhile.
export function createThumbnailRepair(
  document: SavedDocument,
  deps: {
    isNewerDatabase(): boolean
    measure(url: string): Promise<Size | null>
    // Stores the picture only if the project still has this revision.
    store(seen: Seen, preview: string): Promise<unknown>
  },
) {
  const { editor } = document

  async function repair(entry: ProjectEntry) {
    const owner = noteOwner(document)
    const { binding } = owner
    const isSame = () =>
      sameContent(owner) &&
      binding.projectId === entry.id &&
      !binding.refused &&
      binding.seen?.revision === entry.revision &&
      editor.meta().id === entry.id &&
      editor.integrity !== 'suspect'
    if (!isSame()) return
    const canvas = editor.meta()
    const picture = entry.preview ? await deps.measure(entry.preview) : null
    if (picture && hasShapeOf(canvas, picture)) return
    await editor.whenIdle()
    // Do not await between this check and taking the picture.
    if (deps.isNewerDatabase() || !isSame() || editor.busy) return
    const preview = editor.preview()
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
