import { strFromU8, strToU8, unzipSync, zip, zipSync } from 'fflate'
import {
  validateDocument,
  type DrawingDocument,
} from '../editor/document/drawing-document'

export const ARCHIVE_TYPE = 'application/zip'
export const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024
const PROJECT_ENTRY = 'project.json'
// Refuses small archives that would unpack to a huge file.
const MAX_ENTRY_BYTES = 100 * 1024 * 1024

// Large projects are compressed in a worker, so saving does not block drawing.
export function packForStorage(doc: DrawingDocument): Promise<Blob> {
  validateDocument(doc)
  const entry = strToU8(JSON.stringify(doc))
  return new Promise((resolve, reject) => {
    zip({ [PROJECT_ENTRY]: entry }, { level: 4 }, (error, data) => {
      if (error) reject(error)
      else resolve(new Blob([new Uint8Array(data)], { type: ARCHIVE_TYPE }))
    })
  })
}

export function packDocument(doc: DrawingDocument): Blob {
  validateDocument(doc)
  const data = zipSync(
    { [PROJECT_ENTRY]: strToU8(JSON.stringify(doc)) },
    { level: 4 },
  )
  return new Blob([new Uint8Array(data)], { type: ARCHIVE_TYPE })
}

export async function unpackDocument(file: Blob): Promise<DrawingDocument> {
  if (file.size > MAX_ARCHIVE_BYTES)
    throw new Error('Project file exceeds the 25 MiB import limit')
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) =>
        entry.name === PROJECT_ENTRY && entry.originalSize <= MAX_ENTRY_BYTES,
    })
  } catch {
    throw new Error('Unable to read this project archive')
  }
  if (!entries[PROJECT_ENTRY]) throw new Error('Not a valid Inkspace project')
  const parsed: unknown = JSON.parse(strFromU8(entries[PROJECT_ENTRY]))
  validateDocument(parsed)
  return parsed
}
