// Stands in for the project database, to test what an operation compares and writes.
// It has no transactions; those are tested in browsers.
import { NewerDatabaseError, toStorageError } from '../storage/storage-errors'
import type {
  EarlierProject,
  ProjectEntry,
  StoredFile,
} from '../storage/project-database'

function memoryTable<Row extends { id: string }>() {
  const rows = new Map<string, Row>()
  return {
    rows,
    get: async (id: string) => structuredClone(rows.get(id)),
    toArray: async () => [...rows.values()].map((row) => structuredClone(row)),
    async put(row: Row) {
      rows.set(row.id, structuredClone(row))
    },
    async add(row: Row) {
      if (rows.has(row.id)) throw new Error('The key exists')
      rows.set(row.id, structuredClone(row))
    },
    async delete(id: string) {
      rows.delete(id)
    },
  }
}

export const stores = {
  entries: memoryTable<ProjectEntry & Record<string, unknown>>(),
  files: memoryTable<{ id: string; file: StoredFile }>(),
  moved: memoryTable<{ id: string }>(),
  projects: memoryTable<EarlierProject>(),
}
let newer = false
export function resetDatabase(options: { newer?: boolean } = {}) {
  newer = !!options.newer
  for (const table of Object.values(stores)) table.rows.clear()
}

export const isNewerDatabase = () => newer
export const openProjectDatabase = async () => ({
  ...stores,
  transaction: (_mode: string, _tables: unknown, work: () => unknown) => work(),
})
export async function change<T>(work: (tables: typeof stores) => Promise<T>) {
  try {
    if (newer) throw new NewerDatabaseError()
    return await work(stores)
  } catch (error) {
    throw toStorageError(error, 'change')
  }
}
