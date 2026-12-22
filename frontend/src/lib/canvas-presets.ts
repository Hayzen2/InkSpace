// Rules for saved canvas presets and the list of recent canvases. The rules
// work on plain data, so they run inside a database transaction and can be
// tested without a browser.
import {
  categories,
  units,
  type Category,
  type Preset,
  type PresetSettings,
  type Unit,
} from '../editor/canvas'
import { sameSettings } from '../editor/canvas-draft'

export const MAX_PRESETS = 100
export const MAX_NAME = 48
// Where versions without the preset database kept saved presets. It is read
// once, when they are moved, and never changed.
export const EARLIER_KEY = 'ink-saved-presets'
const RECENT_KEY = 'ink-recent-presets'
const MAX_RECENT = 8

// One stored entry. `value` is kept as it was written, even when this
// version cannot read it, so a newer version can still use it.
export interface PresetRow {
  key?: number
  position: number
  value: unknown
}

const isUnit = (u: unknown): u is Unit => units.includes(u as Unit)
const isUnitOrNone = (u: unknown) => u === undefined || isUnit(u)

function parse(value: unknown): Preset | null {
  if (!value || typeof value !== 'object') return null
  const p = value as Record<string, unknown>
  const readable =
    (p.v === undefined || p.v === 1) &&
    typeof p.id === 'string' &&
    !!p.id &&
    typeof p.name === 'string' &&
    isUnit(p.unit) &&
    isUnitOrNone(p.heightUnit) &&
    isUnitOrNone(p.view) &&
    typeof p.background === 'string' &&
    /^(transparent|#[0-9a-f]{6})$/i.test(p.background) &&
    [p.width, p.height, p.dpi].every(Number.isFinite)
  if (!readable) return null
  return {
    id: p.id as string,
    name: p.name as string,
    category: categories.includes(p.category as Category)
      ? (p.category as Category)
      : 'Custom',
    ...pick(p as unknown as PresetSettings),
  }
}
function pick(s: PresetSettings): PresetSettings {
  return {
    width: s.width,
    height: s.height,
    unit: s.unit,
    ...(s.heightUnit ? { heightUnit: s.heightUnit } : {}),
    ...(s.view ? { view: s.view } : {}),
    dpi: s.dpi,
    background: s.background,
  }
}

function readable(rows: readonly PresetRow[]) {
  const seen = new Set<string>()
  const list: { row: PresetRow; preset: Preset }[] = []
  for (const row of rows) {
    const preset = parse(row.value)
    if (!preset || seen.has(preset.id)) continue
    seen.add(preset.id)
    list.push({ row, preset })
  }
  return list
}
export const savedPresets = (rows: readonly PresetRow[]) =>
  readable(rows).map((r) => r.preset)

export const cleanName = (name: string) =>
  name.normalize('NFC').trim().replace(/\s+/g, ' ')
const comparable = (name: string) => cleanName(name).toLowerCase()
export function nameTaken(
  presets: readonly Preset[],
  name: string,
  except?: string,
) {
  return presets.some(
    (p) => p.id !== except && comparable(p.name) === comparable(name),
  )
}

// `seen` is the preset as the user saw it. A change is refused when the part
// it would replace is no longer what the user saw.
export type PresetChange =
  | {
      kind: 'add'
      id: string
      name: string
      settings: PresetSettings
      category: Category
    }
  | { kind: 'rename'; seen: Preset; name: string }
  | { kind: 'update'; seen: Preset; settings: PresetSettings }
  | { kind: 'remove'; seen: Preset }

export type Refusal =
  'missing' | 'changed' | 'duplicate' | 'limit' | 'name' | 'storage'
export const REFUSED: Record<Exclude<Refusal, 'storage'>, string> = {
  missing: 'This preset no longer exists. You can save your settings as new.',
  changed: 'This preset was changed in another tab. Check it and try again.',
  duplicate: 'This name is already in use.',
  limit: `You can keep up to ${MAX_PRESETS} presets. Delete one first.`,
  name: `Enter a name of up to ${MAX_NAME} characters.`,
}

export type PresetPlan =
  | { ok: true; preset: Preset; put: PresetRow }
  | { ok: true; preset: null; remove: number | null }
  | { ok: false; reason: Exclude<Refusal, 'storage'> }

// Decides what a change writes, given the stored rows in order. It touches
// one row at most, so no other entry can be affected.
export function planChange(
  rows: readonly PresetRow[],
  change: PresetChange,
): PresetPlan {
  const list = readable(rows)
  const presets = list.map((r) => r.preset)
  const refuse = (reason: Exclude<Refusal, 'storage'>): PresetPlan => ({
    ok: false,
    reason,
  })
  const checkName = (name: string, except?: string) =>
    !name || name.length > MAX_NAME
      ? 'name'
      : nameTaken(presets, name, except)
        ? 'duplicate'
        : null

  if (change.kind === 'add') {
    const name = cleanName(change.name)
    const problem = checkName(name)
    if (problem) return refuse(problem)
    if (presets.length >= MAX_PRESETS) return refuse('limit')
    const preset: Preset = {
      id: change.id,
      name,
      category: change.category,
      ...pick(change.settings),
    }
    // New presets come first.
    const position = rows.length ? rows[0].position - 1 : 0
    return { ok: true, preset, put: { position, value: preset } }
  }

  const { seen } = change
  const found = list.find((r) => r.preset.id === seen.id)
  if (change.kind === 'remove') {
    if (!found) return { ok: true, preset: null, remove: null }
    if (found.preset.name !== seen.name || !sameSettings(found.preset, seen))
      return refuse('changed')
    return { ok: true, preset: null, remove: found.row.key! }
  }
  if (!found) return refuse('missing')
  // Fields this version does not know stay in the entry.
  const value = { ...(found.row.value as Record<string, unknown>) }
  if (change.kind === 'rename') {
    if (found.preset.name !== seen.name) return refuse('changed')
    const name = cleanName(change.name)
    const problem = checkName(name, seen.id)
    if (problem) return refuse(problem)
    value.name = name
  } else {
    if (!sameSettings(found.preset, seen)) return refuse('changed')
    delete value.heightUnit
    delete value.view
    Object.assign(value, pick(change.settings))
  }
  return {
    ok: true,
    preset: parse(value)!,
    put: { ...found.row, value },
  }
}

// Reads the text an earlier version stored. Every entry of a valid list is
// kept, readable or not.
export function earlierPresets(text: string | null): {
  values: unknown[]
  damaged: boolean
} {
  if (text === null) return { values: [], damaged: false }
  try {
    const list: unknown = JSON.parse(text)
    if (Array.isArray(list)) return { values: list, damaged: false }
  } catch {
    // Handled below: the caller keeps the text.
  }
  return { values: [], damaged: true }
}

// ---- Recent canvases -----------------------------------------------------
// Only a convenience: it stays in local storage, a damaged list is simply
// replaced, and a failed write never affects a preset or a new canvas.

type Store = Pick<Storage, 'getItem' | 'setItem'>
const browserStorage = (): Store => window.localStorage

export function readRecent(storage = browserStorage): Preset[] {
  try {
    const list: unknown = JSON.parse(storage().getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(list)
      ? list.map(parse).filter((p): p is Preset => !!p)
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
      { id: used.id, name: used.name, category: used.category, ...pick(used) },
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
