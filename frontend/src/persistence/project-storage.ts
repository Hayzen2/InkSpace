import Dexie, { type Table } from 'dexie'
import type { DrawingDocument } from '../editor/document/drawing-document'
import { ARCHIVE_TYPE, MAX_ARCHIVE_BYTES } from './project-archive'

export type LocalProject = {
  id: string
  title: string
  updatedAt: number
  file: Blob
  preview?: string
  width?: number
  height?: number
}

// Some rows hold the file as an array buffer and some as a blob.
type StoredProject = Omit<LocalProject, 'file'> & { file: Blob | ArrayBuffer }

function toLocalProject(row: StoredProject): LocalProject {
  return {
    ...row,
    file:
      row.file instanceof Blob
        ? row.file
        : new Blob([row.file], { type: ARCHIVE_TYPE }),
  }
}

class ProjectDatabase extends Dexie {
  projects!: Table<StoredProject, string>
  constructor() {
    super('inkspace-local')
    this.version(1).stores({ projects: 'id, updatedAt' })
  }
}
const db = new ProjectDatabase()

export const storage = {
  // Newest first.
  async list(): Promise<LocalProject[]> {
    const rows = await db.projects.orderBy('updatedAt').reverse().toArray()
    return rows.map(toLocalProject)
  },
  async save(doc: DrawingDocument, file: Blob, preview?: string) {
    if (file.size > MAX_ARCHIVE_BYTES)
      throw new Error(
        'Save exceeds the 25 MiB local project limit. Export a PNG before leaving.',
      )
    await db.projects.put({
      id: doc.id,
      title: doc.title,
      updatedAt: Date.now(),
      file: await file.arrayBuffer(),
      preview,
      width: doc.width,
      height: doc.height,
    })
  },
  async remove(id: string) {
    await db.projects.delete(id)
  },
}
