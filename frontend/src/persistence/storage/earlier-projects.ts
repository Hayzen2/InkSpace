// Projects in the store of earlier versions. They are moved into stores those
// versions cannot reach. What they write afterwards is only recovered as a copy, when
// the user asks for it.
import { announceChange } from './project-changes'
import {
  change,
  isNewerDatabase,
  openProjectDatabase,
  type EarlierProject,
  type ProjectEntry,
} from './project-database'
import { newRevision, toBlob } from './project-storage'
import { toStorageError } from './storage-errors'

// The file is never opened here, so an unreadable one is kept as it is. An earlier
// version or a damaged record may lack a field.
const describe = (row: EarlierProject) => ({
  title: typeof row.title === 'string' ? row.title : 'Untitled',
  updatedAt: Number(row.updatedAt) || 0,
  ...(row.preview && { preview: row.preview }),
  ...(row.width && { width: row.width }),
  ...(row.height && { height: row.height }),
})

// Reads ids only. `late` are projects an earlier version saved after their move.
export async function findEarlierProjects(): Promise<{
  waiting: string[]
  late: string[]
}> {
  const db = await openProjectDatabase()
  if (isNewerDatabase()) return { waiting: [], late: [] }
  try {
    return await db.transaction(
      'r',
      [db.entries, db.moved, db.projects],
      async () => {
        const ids = await db.projects.toCollection().primaryKeys()
        if (!ids.length) return { waiting: [], late: [] }
        const known = new Set([
          ...(await db.moved.toCollection().primaryKeys()),
          ...(await db.entries.toCollection().primaryKeys()),
        ])
        return {
          waiting: ids.filter((id) => !known.has(id)),
          late: ids.filter((id) => known.has(id)),
        }
      },
    )
  } catch (error) {
    throw toStorageError(error, 'open')
  }
}

// Moves one project with its bytes unchanged. In one transaction, so it is always in
// exactly one place and a second tab cannot move it again. Returns null when there is
// nothing left to move.
export async function moveEarlierProject(
  id: string,
): Promise<ProjectEntry | null> {
  const project = await change(async ({ entries, files, moved, projects }) => {
    const row = await projects.get(id)
    if (!row || (await moved.get(id)) || (await entries.get(id))) return null
    const entry = { id, revision: newRevision(), ...describe(row) }
    await entries.add(entry)
    await files.add({ id, file: row.file })
    await moved.add({ id })
    await projects.delete(id)
    return entry
  })
  if (project) announceChange(project.id)
  return project
}

// Stores a late write as a project of its own. Returns null when it was already
// recovered.
export async function recoverEarlierProject(
  id: string,
): Promise<ProjectEntry | null> {
  const project = await change(async ({ entries, files, projects }) => {
    const row = await projects.get(id)
    if (!row) return null
    const copy = crypto.randomUUID()
    const description = describe(row)
    const entry = {
      id: copy,
      revision: newRevision(),
      ...description,
      title: description.title + ' (older tab)',
    }
    await entries.add(entry)
    await files.add({ id: copy, file: row.file })
    await projects.delete(id)
    return entry
  })
  if (project) announceChange(project.id)
  return project
}

// For a project that could not be moved: it stays listed and can be exported.
export async function readEarlierProject(id: string) {
  const db = await openProjectDatabase()
  try {
    const row = await db.projects.get(id)
    return row
      ? { entry: { id, ...describe(row) }, file: toBlob(row.file) }
      : null
  } catch (error) {
    throw toStorageError(error, 'open')
  }
}
