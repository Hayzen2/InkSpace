import { sameSettings } from '../domain/canvas-draft'
import type { Category, Preset, PresetSettings } from './preset-catalog'
import {
  MAX_NAME,
  cleanName,
  nameTaken,
  parsePreset,
  pickSettings,
} from './preset-validation'

export const MAX_PRESETS = 100

export interface PresetRow {
  key?: number
  position: number
  // Kept as written, even when unreadable, so a newer version can still use it.
  value: unknown
}

function readable(rows: readonly PresetRow[]) {
  const seen = new Set<string>()
  const list: { row: PresetRow; preset: Preset }[] = []
  for (const row of rows) {
    const preset = parsePreset(row.value)
    if (!preset || seen.has(preset.id)) continue
    seen.add(preset.id)
    list.push({ row, preset })
  }
  return list
}
export const savedPresets = (rows: readonly PresetRow[]) =>
  readable(rows).map((r) => r.preset)

// `seen` is the preset as the user saw it. A change is refused when another tab
// has changed the part it would replace.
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

// Decides what a change writes, given the stored rows in order. At most one row
// is touched.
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
      ...pickSettings(change.settings),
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
    Object.assign(value, pickSettings(change.settings))
  }
  return {
    ok: true,
    preset: parsePreset(value)!,
    put: { ...found.row, value },
  }
}
