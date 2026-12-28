import Dexie, { type Table } from 'dexie'
import { markStartup } from './library-startup-marks'
import {
  hasCause,
  NewerDatabaseError,
  StorageError,
  toStorageError,
} from './storage-errors'

export interface ProjectEntry {
  id: string
  // New for every change, so a tab can tell whether it has seen the latest one.
  revision: string
  title: string
  // For display and sorting only. Clocks can go back.
  updatedAt: number
  preview?: string
  width?: number
  height?: number
}

// Older projects can hold their file as a Blob.
export type StoredFile = ArrayBuffer | Blob

export interface EarlierProject {
  id: string
  title: string
  updatedAt: number
  file: StoredFile
  preview?: string
  width?: number
  height?: number
}

const DATABASE_NAME = 'inkspace-local'
const DATABASE_VERSION = 2
// The browser counts ten versions for each Dexie version.
const NATIVE_VERSION = DATABASE_VERSION * 10

// Dexie adds missing stores to a newer database just by opening it. Refusing every
// higher version stops that. A newer database still opens without a version.
const guardedFactory = {
  open(name: string, version?: number) {
    if (version !== undefined && version > NATIVE_VERSION)
      throw new NewerDatabaseError()
    const request = version
      ? indexedDB.open(name, version)
      : indexedDB.open(name)
    request.addEventListener('upgradeneeded', () => markStartup('db-upgrade'))
    return request
  },
} as IDBFactory

class ProjectDatabase extends Dexie {
  // One row in each of these per project, always written together.
  entries!: Table<ProjectEntry, string>
  files!: Table<{ id: string; file: StoredFile }, string>
  // Ids of moved projects, kept for good: what appears in `projects` under one of
  // them was written by an earlier version of the app after the move.
  moved!: Table<{ id: string }, string>
  // The only store earlier versions know. It must stay, or they would add it again
  // and raise the database version.
  projects!: Table<EarlierProject, string>

  constructor() {
    super(DATABASE_NAME, { indexedDB: guardedFactory })
    this.version(1).stores({ projects: 'id, updatedAt' })
    this.version(DATABASE_VERSION).stores({
      entries: 'id',
      files: 'id',
      moved: 'id',
    })
  }
}
const db = new ProjectDatabase()

// Called while another tab keeps the database from being upgraded.
export function onDatabaseBlocked(listener: () => void) {
  db.on('blocked', () => {
    markStartup('db-blocked')
    listener()
  })
}

// A later version may have removed a store this one knows, which the class above
// cannot open. This connection takes the stores as they are and is only ever read.
let newer: ProjectDatabase | undefined
async function openNewerDatabase() {
  const found = new Dexie(DATABASE_NAME, { indexedDB: guardedFactory })
  await found.open()
  const names = found.tables.map((table) => table.name)
  if (!names.includes('entries') || !names.includes('files')) {
    found.close()
    throw new StorageError('newer')
  }
  newer = Object.assign(found as ProjectDatabase, {
    entries: found.table('entries'),
    files: found.table('files'),
  })
  return newer
}

// For reading. Every change must go through `change`.
export async function openProjectDatabase(): Promise<ProjectDatabase> {
  if (newer?.isOpen()) return newer
  if (db.isOpen()) return db
  markStartup('db-requested')
  let opened = db
  try {
    await db.open().catch(async (error) => {
      if (!hasCause(error, 'NewerDatabaseError')) throw error
      opened = await openNewerDatabase()
    })
  } catch (error) {
    markStartup('db-failed')
    throw toStorageError(error, 'open')
  }
  markStartup('db-open')
  return opened
}

export function isNewerDatabase() {
  return (
    !!newer?.isOpen() ||
    (db.isOpen() && db.backendDB().version > NATIVE_VERSION)
  )
}
function refuseNewerDatabase() {
  if (isNewerDatabase()) throw new NewerDatabaseError()
}

// The only place that changes stored projects. The work runs in one transaction, so
// it happens completely or not at all, and overlapping changes of other tabs run
// before or after it. It may only await database calls, or the transaction would end
// early. Resolves once the browser reports the transaction as complete.
export async function change<T>(
  work: (stores: ProjectDatabase) => Promise<T>,
): Promise<T> {
  await openProjectDatabase()
  try {
    // A newer database may lack a store, which would hide the reason.
    refuseNewerDatabase()
    return await db.transaction(
      'rw',
      [db.entries, db.files, db.moved, db.projects],
      () => {
        // The connection may have been replaced while the transaction was created.
        refuseNewerDatabase()
        return work(db)
      },
    )
  } catch (error) {
    throw toStorageError(error, 'change')
  }
}
