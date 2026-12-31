import { units, type Unit } from '../../../shared/canvas-dimensions'
import {
  categories,
  type Category,
  type Preset,
  type PresetSettings,
} from './preset-catalog'

export const MAX_NAME = 48

// Local storage key of versions without the preset database. The list is read
// once and never changed.
export const EARLIER_KEY = 'ink-saved-presets'

const isUnit = (u: unknown): u is Unit => units.includes(u as Unit)
const isUnitOrNone = (u: unknown) => u === undefined || isUnit(u)

// Null when this version cannot read the value.
export function parsePreset(value: unknown): Preset | null {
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
    ...pickSettings(p as unknown as PresetSettings),
  }
}

// Only the known settings, without the empty optional ones.
export function pickSettings(s: PresetSettings): PresetSettings {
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

// Every entry of a valid list is kept, even one this version cannot read.
export function earlierPresets(text: string | null): {
  values: unknown[]
  damaged: boolean
} {
  if (text === null) return { values: [], damaged: false }
  try {
    const list: unknown = JSON.parse(text)
    if (Array.isArray(list)) return { values: list, damaged: false }
  } catch {
    // Reported as damaged below.
  }
  return { values: [], damaged: true }
}
