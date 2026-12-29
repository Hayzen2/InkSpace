// Reads and prepares the project database without the app.
import type { Page } from '@playwright/test'

export type EntryRow = {
  id: string
  revision: string
  title: string
  updatedAt: number
  preview?: string
  width?: number
  height?: number
}
export type EarlierRow = {
  id: string
  title: string
  updatedAt: number
  // Bytes, stored as a Blob when `blob` is set.
  file: number[]
  blob?: boolean
  preview?: string
  width?: number
  height?: number
}
export interface DatabaseContent {
  version: number
  stores: string[]
  entries: EntryRow[]
  files: { id: string; file: number[] }[]
  moved: string[]
  projects: EarlierRow[]
}

export async function databaseContent(p: Page): Promise<DatabaseContent> {
  const content = await p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('inkspace-local')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const stores = [...db.objectStoreNames]
    type StoredRow = { id: string; file?: unknown }
    // As text, because sending every byte as a number takes seconds for a large file.
    const base64 = (file: BlobPart) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve((reader.result as string).split(',')[1])
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(new Blob([file]))
      })
    const all = async (name: string) => {
      if (!stores.includes(name)) return []
      const request = db.transaction(name).objectStore(name).getAll()
      const rows = await new Promise<StoredRow[]>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      for (const row of rows)
        if (row.file) row.file = await base64(row.file as BlobPart)
      return rows
    }
    const content = {
      version: db.version,
      stores,
      entries: await all('entries'),
      files: await all('files'),
      moved: (await all('moved')).map((row) => row.id),
      projects: await all('projects'),
    }
    db.close()
    return content
  })
  for (const row of [...content.files, ...content.projects])
    if (typeof row.file === 'string')
      row.file = [...Buffer.from(row.file, 'base64')]
  return content as unknown as DatabaseContent
}

// Every stored project with its file, as one row each.
export async function storedProjects(p: Page) {
  const { entries, files } = await databaseContent(p)
  return entries
    .map((entry) => ({
      ...entry,
      file: files.find((f) => f.id === entry.id)!.file,
    }))
    .sort((a, b) => a.id.localeCompare(b.id))
}

// Creates the database as version 1 of the app did. Run it on a page of the same
// origin that has not loaded the app.
export function createEarlierDatabase(p: Page, rows: EarlierRow[]) {
  return p.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('inkspace-local', 10)
        request.onerror = () => reject(request.error)
        request.onupgradeneeded = () =>
          request.result
            .createObjectStore('projects', { keyPath: 'id' })
            .createIndex('updatedAt', 'updatedAt')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('projects', 'readwrite')
          for (const { blob, file, ...row } of rows) {
            const bytes = new Uint8Array(file)
            tx.objectStore('projects').put({
              ...row,
              file: blob
                ? new Blob([bytes], { type: 'application/zip' })
                : bytes.buffer,
            })
          }
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = tx.onabort = () => reject(tx.error)
        }
      }),
    rows,
  )
}

export type ProjectRow = Partial<EntryRow> & {
  id: string
  title: string
  file: number[]
}

// Creates the database as this version does, with projects in it. Run it on a page of
// the same origin that has not loaded the app.
export function createDatabase(p: Page, rows: ProjectRow[]) {
  return p.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('inkspace-local', 20)
        request.onerror = () => reject(request.error)
        request.onupgradeneeded = () => {
          const db = request.result
          db.createObjectStore('projects', { keyPath: 'id' }).createIndex(
            'updatedAt',
            'updatedAt',
          )
          for (const name of ['entries', 'files', 'moved'])
            db.createObjectStore(name, { keyPath: 'id' })
        }
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['entries', 'files'], 'readwrite')
          for (const { file, ...entry } of rows) {
            tx.objectStore('entries').put({
              revision: 'first',
              updatedAt: 1,
              ...entry,
            })
            tx.objectStore('files').put({
              id: entry.id,
              file: new Uint8Array(file).buffer,
            })
          }
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = tx.onabort = () => reject(tx.error)
        }
      }),
    rows,
  )
}

// What a tab of an earlier version does when it saves: a plain write to its store.
export function saveAsEarlierVersion(p: Page, row: EarlierRow) {
  return p.evaluate(
    ({ file, ...row }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('inkspace-local')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('projects', 'readwrite')
          tx.objectStore('projects').put({
            ...row,
            file: new Uint8Array(file).buffer,
          })
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    row,
  )
}

// Keeps every change to projects waiting until the returned function is called, so
// a test decides the order without timers. Holding `entries` also holds reading;
// holding `moved` does not.
export async function holdProjectChanges(
  p: Page,
  store: 'entries' | 'moved' = 'entries',
) {
  await p.evaluate(
    (store) =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('inkspace-local')
        open.onsuccess = () => {
          const tx = open.result.transaction(store, 'readwrite')
          let released = false
          const ended = new Promise<void>((done) => {
            tx.oncomplete = () => {
              open.result.close()
              done()
            }
          })
          Object.assign(window, {
            release: () => {
              released = true
              return ended
            },
          })
          const next = () => {
            if (!released) tx.objectStore(store).get('none').onsuccess = next
          }
          next()
          resolve()
        }
      }),
    store,
  )
  return () =>
    p.evaluate(() =>
      (window as unknown as { release: () => Promise<void> }).release(),
    )
}

// Tells when the page has asked the browser for stored projects. From then on the
// browser keeps the order, also between tabs. Call it before the action starts.
export async function watchProjectRequests(p: Page) {
  await p.evaluate(() => {
    const requests: string[] = []
    Object.assign(window, { requests })
    // The database library keeps its own reference to `transaction` from the moment it
    // connects, so replacing that function here would go unnoticed.
    const { objectStore } = IDBTransaction.prototype
    IDBTransaction.prototype.objectStore = function (name) {
      requests.push(this.mode)
      return objectStore.call(this, name)
    }
  })
  const until = async (wanted: IDBTransactionMode[]) => {
    await p.waitForFunction(
      (wanted) =>
        (window as unknown as { requests: string[] }).requests.some((mode) =>
          (wanted as string[]).includes(mode),
        ),
      wanted,
    )
    // The answer to a later call shows that the browser has received the request.
    await p.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('inkspace-local')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            open.result.close()
            resolve()
          }
        }),
    )
  }
  return {
    change: () => until(['readwrite']),
    // While another tab changes projects, reading waits for it as well.
    readOrChange: () => until(['readonly', 'readwrite']),
  }
}

// Adds a project as this version stores it, with any file.
export function storeProject(
  p: Page,
  entry: Partial<EntryRow> & { id: string; title: string },
  file: Uint8Array,
) {
  return p.evaluate(
    ({ entry, file }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('inkspace-local')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['entries', 'files'], 'readwrite')
          tx.objectStore('entries').put({
            revision: 'first',
            updatedAt: 1,
            ...entry,
          })
          tx.objectStore('files').put({
            id: entry.id,
            file: new Uint8Array(file).buffer,
          })
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    { entry, file: [...file] },
  )
}
