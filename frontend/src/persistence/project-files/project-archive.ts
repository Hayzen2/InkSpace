import { strToU8, zip } from 'fflate'
import {
  validateDocument,
  type DrawingDocument,
} from '../../editor/document/drawing-document'

export const ARCHIVE_TYPE = 'application/zip'
export const PROJECT_ENTRY = 'project.json'

export interface ArchiveLimits {
  archiveBytes: number
  // The unpacked size of the project inside.
  entryBytes: number
}
// The reader and the writer share these limits, so every file that is written
// normally can be opened again.
export const ARCHIVE_LIMITS: ArchiveLimits = {
  archiveBytes: 64 * 1024 * 1024,
  entryBytes: 100 * 1024 * 1024,
}

// The most that versions before these limits could open.
export const EARLIER_ARCHIVE_BYTES = 25 * 1024 * 1024

// Why a file cannot be opened, in words for the user.
export class ProjectFileError extends Error {}

export interface PackedProject {
  file: Blob
  // False when Inkspace could not open this file again.
  reopenable: boolean
}

// Large projects are compressed in a worker, so packing does not block drawing.
export async function packProject(
  doc: DrawingDocument,
): Promise<PackedProject> {
  validateDocument(doc)
  const entry = strToU8(JSON.stringify(doc))
  // Read now: the buffer moves to the worker, which leaves this array empty.
  const entryBytes = entry.length
  const file = await new Promise<Blob>((resolve, reject) => {
    zip(
      { [PROJECT_ENTRY]: entry },
      { level: 4, consume: true },
      (error, data) => {
        if (error) reject(error)
        else
          resolve(
            new Blob([data as Uint8Array<ArrayBuffer>], { type: ARCHIVE_TYPE }),
          )
      },
    )
  })
  return {
    file,
    reopenable:
      file.size <= ARCHIVE_LIMITS.archiveBytes &&
      entryBytes <= ARCHIVE_LIMITS.entryBytes,
  }
}
