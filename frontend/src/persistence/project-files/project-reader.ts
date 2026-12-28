import {
  validateDocument,
  type DrawingDocument,
} from '../../editor/document/drawing-document'
import { stopUnless, unpackEntry } from './archive-directory'
import { isCompleteLayerImage } from './layer-image-check'
import { ARCHIVE_LIMITS, ProjectFileError } from './project-archive'

const FORMAT_VERSION = 1
// Fields this version understands. Anything else would be lost on saving.
const DOCUMENT_FIELDS = new Set([
  'version',
  'id',
  'cloudId',
  'title',
  'width',
  'height',
  'dpi',
  'background',
  'layers',
])
const LAYER_FIELDS = new Set([
  'id',
  'name',
  'visible',
  'opacity',
  'locked',
  'blend',
  'png',
])

const INVALID = 'This file is not a valid Inkspace project.'
const NEWER =
  'This project was made with a newer version of Inkspace. Reload or update Inkspace to open it.'
const BROKEN_IMAGE =
  'Could not decode a raster layer. The project file is damaged and was not opened.'

// What the user must know and accept before the project opens as a copy.
export type Concern = 'damaged' | 'unknown-fields'

export interface ReadResult {
  // Unknown fields are still in it.
  document: DrawingDocument
  concerns: Concern[]
}

// Work longer than this between two pauses would be visible as a stopped page.
const PAUSE_EVERY_MS = 30

// Lets the page react. Timers would be slowed down in a background tab.
function yieldToPage() {
  return new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })
}

function parseDocument(text: string): DrawingDocument {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new ProjectFileError(INVALID)
  }
  if (!parsed || typeof parsed !== 'object') throw new ProjectFileError(INVALID)
  // Checked before anything else, because a newer format may change every field.
  const { version } = parsed as { version?: unknown }
  if (Number.isInteger(version) && (version as number) > FORMAT_VERSION)
    throw new ProjectFileError(NEWER)
  if (version !== FORMAT_VERSION) throw new ProjectFileError(INVALID)
  try {
    validateDocument(parsed)
  } catch (error) {
    throw new ProjectFileError(`${INVALID} ${(error as Error).message}.`)
  }
  if (!parsed.id || parsed.layers.some((layer) => !layer.id))
    throw new ProjectFileError(`${INVALID} An identifier is missing.`)
  return parsed
}

function hasUnknownFields(doc: DrawingDocument) {
  return (
    Object.keys(doc).some((key) => !DOCUMENT_FIELDS.has(key)) ||
    doc.layers.some((layer) =>
      Object.keys(layer).some((key) => !LAYER_FIELDS.has(key)),
    )
  )
}

// Reads a project from untrusted bytes. Throws a ProjectFileError with a message for
// the user, or another error once `current` returns false. Creates no canvas.
export async function readProject(
  file: Blob,
  current: () => boolean,
  limits = ARCHIVE_LIMITS,
): Promise<ReadResult> {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const decode = (piece?: Uint8Array) => {
    try {
      return decoder.decode(piece, { stream: !!piece })
    } catch {
      throw new ProjectFileError(INVALID)
    }
  }
  let text: string[] = []
  const { checksumMatches } = await unpackEntry(
    file,
    limits,
    (piece) => text.push(decode(piece)),
    current,
  )
  text.push(decode())
  stopUnless(current)
  const document = parseDocument(text.join(''))
  // The images are checked next to the parsed document only.
  text = []

  let worked = performance.now()
  async function pause() {
    if (performance.now() - worked > PAUSE_EVERY_MS) {
      await yieldToPage()
      worked = performance.now()
    }
    stopUnless(current)
  }
  for (const { png } of document.layers)
    if (png && !(await isCompleteLayerImage(png, document, pause)))
      throw new ProjectFileError(BROKEN_IMAGE)

  const concerns: Concern[] = []
  if (!checksumMatches) concerns.push('damaged')
  if (hasUnknownFields(document)) concerns.push('unknown-fields')
  return { document, concerns }
}
