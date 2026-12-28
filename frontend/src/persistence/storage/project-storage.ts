import {
  withoutCloudLink,
  type DrawingDocument,
} from '../../editor/document/drawing-document'
import {
  ARCHIVE_TYPE,
  ProjectFileError,
  packProject,
} from '../project-files/project-archive'
import {
  change,
  openProjectDatabase,
  type ProjectEntry,
  type StoredFile,
} from './project-database'
import { announceChange } from './project-changes'
import { readProject } from '../project-files/project-reader'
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
  // Bytes, not a blob: a transaction would not wait until a blob is read.
  file: ArrayBuffer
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
  return {
    id,
    title,
    width,
    height,
    preview,
    file: await file.arrayBuffer(),
  }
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

// The project under a new name, ready to be saved. Changes only the title, so
// information this version does not know is kept.
export async function renamedContent(
  { entry, file }: { entry: ProjectEntry; file: Blob },
  title: string,
  current: () => boolean,
): Promise<ProjectContent> {
  const { document, concerns } = await readProject(file, current)
  // Packing again would give the damaged file a correct checksum.
  if (concerns.includes('damaged'))
    throw new ProjectFileError(
      'This project is damaged, so it was not renamed. You can open it as a copy or export it.',
    )
  return packForStorage(
    { ...withStoredIdentity(document, entry), title },
    entry.preview,
  )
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

  // One project without its file. Null when it is not stored.
  entry(id: string): Promise<ProjectEntry | null> {
    return reading(async (db) => {
      const row = await db.entries.get(id)
      return row && isEntry(row) ? row : null
    })
  },

  // The only call that returns a project file, and it reads just this one.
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

  // `keepThumbnail` is for content whose picture was read earlier: the stored one may
  // have been replaced since, which does not change the revision.
  async save(
    content: ProjectContent,
    seen: Seen | null,
    options: { keepThumbnail?: boolean } = {},
  ): Promise<ChangeResult> {
    const { file, ...description } = content
    const result = await change<ChangeResult>(async ({ entries, files }) => {
      const stored = await entries.get(content.id)
      if (!isUnchanged(stored, seen))
        return { kind: 'refused', current: stored ?? null }
      const entry = {
        ...description,
        ...(options.keepThumbnail && { preview: stored?.preview }),
        revision: newRevision(),
        updatedAt: Date.now(),
      }
      await entries.put(entry)
      await files.put({ id: content.id, file })
      return { kind: 'stored', entry }
    })
    if (result.kind === 'stored') announceChange(result.entry.id)
    return result
  },

  // Copies the stored project byte for byte, so nothing is lost and the file need not
  // be readable. The entry gets only the fields known here: another one could tie the
  // copy to something that belongs to the original. Null when the project is gone.
  async copy(
    id: string,
    nameFor: (title: string) => string,
  ): Promise<ProjectEntry | null> {
    const copy = await change(async ({ entries, files }) => {
      const source = await entries.get(id)
      const stored = await files.get(id)
      if (!source || !stored || !isEntry(source)) return null
      const { title, preview, width, height } = source
      const entry = {
        id: crypto.randomUUID(),
        revision: newRevision(),
        title: nameFor(title),
        updatedAt: Date.now(),
        ...(preview && { preview }),
        ...(width && { width }),
        ...(height && { height }),
      }
      // `add` fails instead of replacing a project.
      await entries.add(entry)
      await files.add({ id: entry.id, file: stored.file })
      return entry
    })
    if (copy) announceChange(copy.id)
    return copy
  },

  // Keeps revision and date, because the project itself does not change. Null when it
  // was changed or deleted since, and nothing was stored.
  async replaceThumbnail(
    seen: Seen,
    preview: string,
  ): Promise<ProjectEntry | null> {
    const entry = await change(async ({ entries }) => {
      const stored = await entries.get(seen.id)
      if (!stored || !isUnchanged(stored, seen)) return null
      const repaired = { ...stored, preview }
      await entries.put(repaired)
      return repaired
    })
    if (entry) announceChange(entry.id)
    return entry
  },

  async remove(seen: Seen): Promise<ChangeResult> {
    const result = await change<ChangeResult>(async ({ entries, files }) => {
      const stored = await entries.get(seen.id)
      if (!stored || !isUnchanged(stored, seen))
        return { kind: 'refused', current: stored ?? null }
      await entries.delete(seen.id)
      await files.delete(seen.id)
      return { kind: 'stored', entry: stored }
    })
    if (result.kind === 'stored') announceChange(seen.id)
    return result
  },
}
export type ProjectStorage = typeof storage
