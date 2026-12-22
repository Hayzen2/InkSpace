// Saved canvas presets in the browser's database. Every change reads the
// list, checks for conflicts and writes inside one read-write transaction.
// The browser runs such transactions one after another, whichever tab they
// come from, so no change can be lost or based on an old list.
//
// Presets have a database of their own. Adding them to the project database
// would raise its version, which disconnects tabs still running an earlier
// version from their project storage.
import Dexie, { type Table } from 'dexie'
import type { Category, Preset, PresetSettings } from '../canvas-dimensions'
import {
  EARLIER_KEY,
  REFUSED,
  earlierPresets,
  planChange,
  savedPresets,
  type PresetChange,
  type PresetRow,
  type Refusal,
} from './preset-changes'

const NAME = 'inkspace-presets'
const VERSION = 1
const MOVED = 'moved'
// The exact text of the earlier list, kept so damaged data can be recovered.
type Moved = { key: typeof MOVED; text: string | null; damaged: boolean }

const UNAVAILABLE =
  'Saved presets are not available right now. You can still create a canvas.'
const FULL = 'Browser storage is full. The preset was not changed.'
const NOT_STORED = 'The preset could not be stored. Nothing was changed.'
const RELOAD =
  'Inkspace was updated in another tab. Reload this page to use saved presets.'
export const BLOCKED =
  'Close other Inkspace tabs to use saved presets. You can still create a canvas.'
export const DAMAGED =
  'Presets from an earlier version were damaged and could not be loaded. A copy was kept.'

export type ChangeResult =
  | { ok: true; saved: Preset[]; preset: Preset | null }
  // `saved` is null when the current list is not known.
  | { ok: false; reason: Refusal; message: string; saved: Preset[] | null }

export interface PresetStore {
  // `saved` is null when the list could not be read.
  read(): Promise<{ saved: Preset[] | null; problem: string }>
  add(
    name: string,
    settings: PresetSettings,
    category: Category,
  ): Promise<ChangeResult>
  rename(seen: Preset, name: string): Promise<ChangeResult>
  update(seen: Preset, settings: PresetSettings): Promise<ChangeResult>
  remove(seen: Preset): Promise<ChangeResult>
  // Waits for running changes, then disconnects.
  close(): Promise<void>
}

class PresetDatabase extends Dexie {
  presets!: Table<PresetRow, number>
  meta!: Table<Moved, string>
  constructor() {
    super(NAME)
    this.version(VERSION).stores({ presets: '++key, position', meta: 'key' })
  }
}

// Dexie wraps the browser's error, so the cause can be one level down.
function caused(error: unknown, name: string): boolean {
  const e = error as { name?: string; inner?: unknown } | undefined
  return !!e && (e.name === name || caused(e.inner, name))
}
class OutdatedError extends Error {}

export function createPresetStore(hooks: {
  // Another tab committed a change; the list should be read again.
  changed(): void
  // Opening waits for another tab to let go of the database.
  blocked(): void
}): PresetStore {
  const db = new PresetDatabase()
  db.on('blocked', () => hooks.blocked())
  const channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(NAME)
  if (channel) channel.onmessage = () => hooks.changed()
  const running = new Set<Promise<unknown>>()

  // Moves presets of an earlier version, once. It is part of the calling
  // transaction: entries and the mark are stored together or not at all, and
  // a second tab waits and then finds the mark. The earlier list stays where
  // it is, but once the mark exists nothing reads it again.
  async function moveEarlier(): Promise<boolean> {
    if (await db.meta.get(MOVED)) return false
    let text: string | null
    try {
      text = localStorage.getItem(EARLIER_KEY)
    } catch {
      // Not readable now. Without the mark, a later visit tries again.
      return false
    }
    const { values, damaged } = earlierPresets(text)
    const last = await db.presets.orderBy('position').last()
    const start = last ? last.position + 1 : 0
    for (const [i, value] of values.entries())
      await db.presets.add({ position: start + i, value })
    await db.meta.add({ key: MOVED, text, damaged })
    return damaged
  }

  const rows = () => db.presets.orderBy('position').toArray()

  // Resolves only after the transaction has committed.
  function transact<T>(work: () => Promise<T>): Promise<T> {
    const task = (async () => {
      // After a failed open or a disconnect, this tries once more.
      if (!db.isOpen()) await db.open()
      // Dexie also opens a database that a later version of the app has
      // upgraded. This version must not write to a format it does not know.
      // The browser counts ten versions for each of Dexie's.
      if (db.backendDB().version > VERSION * 10) {
        db.close()
        throw new OutdatedError()
      }
      return db.transaction('rw', db.presets, db.meta, work)
    })()
    running.add(task)
    const done = () => running.delete(task)
    task.then(done, done)
    return task
  }

  async function apply(change: PresetChange): Promise<ChangeResult> {
    try {
      const { plan, saved } = await transact(async () => {
        await moveEarlier()
        const plan = planChange(await rows(), change)
        if (plan.ok) {
          if (plan.preset) await db.presets.put(plan.put)
          else if (plan.remove !== null) await db.presets.delete(plan.remove)
        }
        return { plan, saved: savedPresets(await rows()) }
      })
      if (!plan.ok)
        return {
          ok: false,
          reason: plan.reason,
          message: REFUSED[plan.reason],
          saved,
        }
      channel?.postMessage('changed')
      return { ok: true, saved, preset: plan.preset }
    } catch (error) {
      console.warn('Inkspace could not store a canvas preset.', error)
      const message = caused(error, 'QuotaExceededError')
        ? FULL
        : db.isOpen()
          ? NOT_STORED
          : error instanceof OutdatedError
            ? RELOAD
            : UNAVAILABLE
      return { ok: false, reason: 'storage', message, saved: null }
    }
  }

  return {
    async read() {
      try {
        const { damaged, list } = await transact(async () => ({
          damaged: await moveEarlier(),
          list: await rows(),
        }))
        return { saved: savedPresets(list), problem: damaged ? DAMAGED : '' }
      } catch (error) {
        console.warn('Inkspace could not read canvas presets.', error)
        return {
          saved: null,
          problem: error instanceof OutdatedError ? RELOAD : UNAVAILABLE,
        }
      }
    },
    add: (name, settings, category) =>
      apply({ kind: 'add', id: crypto.randomUUID(), name, settings, category }),
    rename: (seen, name) => apply({ kind: 'rename', seen, name }),
    update: (seen, settings) => apply({ kind: 'update', seen, settings }),
    remove: (seen) => apply({ kind: 'remove', seen }),
    async close() {
      if (channel) channel.onmessage = null
      await Promise.allSettled(running)
      channel?.close()
      db.close()
    },
  }
}
