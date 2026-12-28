import { sameSettings } from '../domain/canvas-draft'
import type { Preset } from './preset-catalog'
import { parsePreset, pickSettings } from './preset-validation'

const RECENT_KEY = 'ink-recent-presets'
const MAX_RECENT = 8

type Store = Pick<Storage, 'getItem' | 'setItem'>
const browserStorage = (): Store => window.localStorage

// The list is only a convenience, so a damaged one is simply replaced.
export function readRecent(storage = browserStorage): Preset[] {
  try {
    const list: unknown = JSON.parse(storage().getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(list)
      ? list.map(parsePreset).filter((p): p is Preset => !!p)
      : []
  } catch {
    return []
  }
}

// Returns whether the list was stored.
function writeRecent(items: Preset[], storage: () => Store) {
  try {
    storage().setItem(RECENT_KEY, JSON.stringify(items.slice(0, MAX_RECENT)))
    return true
  } catch {
    return false
  }
}

export function rememberRecent(used: Preset, storage = browserStorage) {
  return writeRecent(
    [
      {
        id: used.id,
        name: used.name,
        category: used.category,
        ...pickSettings(used),
      },
      ...readRecent(storage).filter(
        (p) => p.id !== used.id || !sameSettings(p, used),
      ),
    ],
    storage,
  )
}

export function renameRecent(
  id: string,
  name: string,
  storage = browserStorage,
) {
  const items = readRecent(storage)
  if (!items.some((p) => p.id === id)) return true
  return writeRecent(
    items.map((p) => (p.id === id ? { ...p, name } : p)),
    storage,
  )
}

export function removeRecent(id: string, storage = browserStorage) {
  const items = readRecent(storage)
  if (!items.some((p) => p.id === id)) return true
  return writeRecent(
    items.filter((p) => p.id !== id),
    storage,
  )
}
