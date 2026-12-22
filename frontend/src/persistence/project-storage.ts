import {
  withoutCloudLink,
  type DrawingDocument,
} from '../editor/document/drawing-document'
import { ARCHIVE_TYPE, ProjectFileError, packProject } from './project-archive'
import {
  change,
  openProjectDatabase,
  type ProjectEntry,
  type StoredFile,
} from './project-database'
import { readProject } from './project-reader'
import { StorageError, toStorageError } from './storage-errors'

export type { ProjectEntry } from './project-database'

// A project as the user saw it. A change is refused when it was changed since.
export interface Seen {
  id: string
  revision: string
}
export type ChangeResult =
  | { kind: 'stored'; entry: ProjectEntry }
  // Nothing was changed. `current` is null when the project was deleted.
  | { kind: 'refused'; current: ProjectEntry | null }

export interface ProjectContent {
  id: string
  title: string
  width: number
  height: number
  preview?: string
  file: Blob
}

export const newRevision = () => crypto.randomUUID()

export const toBlob = (file: StoredFile) =>
  file instanceof Blob ? file : new Blob([file], { type: ARCHIVE_TYPE })

const isEntry = (row: Partial<ProjectEntry>): row is ProjectEntry =>
  [row.id, row.revision, row.title].every((v) => typeof v === 'string') &&
  typeof row.updatedAt === 'number'

// Whether the stored project is the one the user saw. `seen` is null for a project
// that was never stored.
const isUnchanged = (stored: ProjectEntry | undefined, seen: Seen | null) =>
  stored?.revision === seen?.revision

export async function packForStorage(
  data: DrawingDocument,
  preview: string | undefined,
): Promise<ProjectContent> {
  const { file, reopenable } = await packProject(data)
  if (!reopenable) throw new StorageError('too-large')
  const { id, title, width, height } = data
  return { id, title, width, height, preview, file }
}

// The id a project is stored under is its only identity. The file of a recovered
// copy still names the original project, so what it says about itself is replaced.
export function withStoredIdentity(
  document: DrawingDocument,
  entry: { id: string; title: string },
): DrawingDocument {
  if (document.id === entry.id) return document
  return { ...withoutCloudLink(document), id: entry.id, title: entry.title }
}

async function reading<T>(
  work: (db: Awaited<ReturnType<typeof openProjectDatabase>>) => Promise<T>,
) {
  const db = await openProjectDatabase()
  try {
    return await work(db)
  } catch (error) {
    throw toStorageError(error, 'open')
  }
}

export const storage = {
  // Newest first, without the project files. Never writes.
  list(): Promise<ProjectEntry[]> {
    return reading(async (db) => {
      const rows = await db.entries.toArray()
      return rows.filter(isEntry).sort((a, b) => b.updatedAt - a.updatedAt)
    })
  },

  // The only call that reads a project file, and it reads just this one.
  read(id: string): Promise<{ entry: ProjectEntry; file: Blob } | null> {
    return reading((db) =>
      db.transaction('r', [db.entries, db.files], async () => {
        const entry = await db.entries.get(id)
        const stored = await db.files.get(id)
        return entry && stored && isEntry(entry)
          ? { entry, file: toBlob(stored.file) }
          : null
      }),
    )
  },

  async save(
    content: ProjectContent,
    seen: Seen | null,
  ): Promise<ChangeResult> {
    const { file, ...description } = content
    // Read before the transaction, which would not wait for it.
    const bytes = await file.arrayBuffer()
    return change(async ({ entries, files }) => {
      const stored = await entries.get(content.id)
      if (!isUnchanged(stored, seen))
        return { kind: 'refused', current: stored ?? null }
      const entry = {
        ...description,
        revision: newRevision(),
        updatedAt: Date.now(),
      }
      await entries.put(entry)
      await files.put({ id: content.id, file: bytes })
      return { kind: 'stored', entry }
    })
  },

  // Changes only the title, so information this version does not know is kept.
  async rename(seen: Seen, title: string): Promise<ChangeResult> {
    const found = await storage.read(seen.id)
    if (!found || !isUnchanged(found.entry, seen))
      return { kind: 'refused', current: found?.entry ?? null }
    const { document, concerns } = await readProject(found.file, () => true)
    // Packing again would give the damaged file a correct checksum.
    if (concerns.includes('damaged'))
      throw new ProjectFileError(
        'This project is damaged, so it was not renamed. You can open it as a copy or export it.',
      )
    const renamed = { ...withStoredIdentity(document, found.entry), title }
    return storage.save(
      await packForStorage(renamed, found.entry.preview),
      seen,
    )
  },

  remove(seen: Seen): Promise<ChangeResult> {
    return change(async ({ entries, files }) => {
      const stored = await entries.get(seen.id)
      if (!stored || !isUnchanged(stored, seen))
        return { kind: 'refused', current: stored ?? null }
      await entries.delete(seen.id)
      await files.delete(seen.id)
      return { kind: 'stored', entry: stored }
    })
  },
}
export type ProjectStorage = typeof storage
