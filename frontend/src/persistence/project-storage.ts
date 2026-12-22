import Dexie, { type Table } from 'dexie'
import { strToU8, strFromU8, zip, zipSync, unzipSync } from 'fflate'
import type { DrawingDocument } from '../editor/document/drawing-document'
import { validateDocument } from '../editor/document/drawing-document'

const MAX_IMPORT = 25 * 1024 * 1024

export type LocalProject = {
  id: string
  title: string
  updatedAt: number
  file: Blob
  preview?: string
  width?: number
  height?: number
}
type StoredProject = Omit<LocalProject, 'file'> & { file: Blob | ArrayBuffer }
function asProject(row: StoredProject): LocalProject {
  return {
    ...row,
    file:
      row.file instanceof Blob
        ? row.file
        : new Blob([row.file], { type: 'application/zip' }),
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

// fflate delegates large entries to a worker. Small blank canvases avoid worker startup.
export function packForStorage(doc: DrawingDocument): Promise<Blob> {
  validateDocument(doc)
  const entry = strToU8(JSON.stringify(doc))
  return new Promise((resolve, reject) => {
    zip({ 'project.json': entry }, { level: 4 }, (error, data) => {
      if (error) reject(error)
      else
        resolve(new Blob([new Uint8Array(data)], { type: 'application/zip' }))
    })
  })
}

export function packDocument(doc: DrawingDocument): Blob {
  validateDocument(doc)
  const data = zipSync(
    { 'project.json': strToU8(JSON.stringify(doc)) },
    { level: 4 },
  )
  return new Blob([new Uint8Array(data)], { type: 'application/zip' })
}

export async function unpackDocument(file: Blob): Promise<DrawingDocument> {
  if (file.size > MAX_IMPORT)
    throw new Error('Project file exceeds the 25 MiB import limit')
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) =>
        entry.name === 'project.json' &&
        entry.originalSize <= 100 * 1024 * 1024,
    })
  } catch {
    throw new Error('Unable to read this project archive')
  }
  if (!entries['project.json']) throw new Error('Not a valid Inkspace project')
  const parsed: unknown = JSON.parse(strFromU8(entries['project.json']))
  validateDocument(parsed)
  return parsed
}

export async function saveLocal(
  doc: DrawingDocument,
  file: Blob,
  preview?: string,
): Promise<void> {
  if (file.size > MAX_IMPORT)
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
}

export interface StorageService {
  list(): Promise<LocalProject[]>
  save: typeof saveLocal
  remove(id: string): Promise<void>
}
export const storage: StorageService = {
  list: async () =>
    (await db.projects.orderBy('updatedAt').reverse().toArray()).map(asProject),
  save: saveLocal,
  remove: (id) => db.projects.delete(id),
}

export async function loadLatest(): Promise<DrawingDocument | null> {
  const item = await db.projects.orderBy('updatedAt').last()
  return item ? unpackDocument(asProject(item).file) : null
}
