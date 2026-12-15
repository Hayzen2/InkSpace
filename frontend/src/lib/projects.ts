import Dexie, { type Table } from 'dexie'
import { strToU8, strFromU8, zipSync, unzipSync } from 'fflate'
import type { DrawingDocument } from '../editor/model'
import { validateDocument } from '../editor/model'

const MAX_IMPORT = 25 * 1024 * 1024

type LocalProject = { id: string; title: string; updatedAt: number; file: Blob }
class ProjectDatabase extends Dexie {
  projects!: Table<LocalProject, string>
  constructor() {
    super('inkspace-local')
    this.version(1).stores({ projects: 'id, updatedAt' })
  }
}
const db = new ProjectDatabase()

export function packDocument(doc: DrawingDocument): Blob {
  validateDocument(doc)
  const data = zipSync({ 'project.json': strToU8(JSON.stringify(doc)) }, { level: 4 })
  return new Blob([new Uint8Array(data)], { type: 'application/zip' })
}

export async function unpackDocument(file: Blob): Promise<DrawingDocument> {
  if (file.size > MAX_IMPORT) throw new Error('Project file exceeds the 25 MiB import limit')
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) => entry.name === 'project.json' && entry.originalSize <= 100 * 1024 * 1024,
    })
  } catch {
    throw new Error('Unable to read this project archive')
  }
  if (!entries['project.json']) throw new Error('Not a valid Inkspace project')
  const parsed: unknown = JSON.parse(strFromU8(entries['project.json']))
  validateDocument(parsed)
  return parsed
}

export async function saveLocal(doc: DrawingDocument, file: Blob): Promise<void> {
  await db.projects.put({ id: doc.id, title: doc.title, updatedAt: Date.now(), file })
}

export async function loadLatest(): Promise<DrawingDocument | null> {
  const item = await db.projects.orderBy('updatedAt').last()
  return item ? unpackDocument(item.file) : null
}
