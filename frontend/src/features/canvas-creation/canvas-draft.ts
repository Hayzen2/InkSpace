// The rules behind the size, resolution and orientation fields of the New
// canvas dialog. Each side keeps the value and unit it was entered in.
// Everything shown in another unit is calculated from that value and never
// replaces it, so looking at a size in another unit cannot change the canvas.
import {
  DECIMALS,
  INCHES,
  convert,
  divRound,
  format,
  inspect,
  scaled,
  type Preset,
  type PresetSettings,
  type Unit,
} from './canvas-dimensions'

export type Axis = 'width' | 'height'
export interface Side {
  value: number
  unit: Unit
}
// Exact proportions. `pixels` tells whether they came from whole pixels or
// from the entered physical sizes.
interface Ratio {
  width: bigint
  height: bigint
  pixels: boolean
}
export interface CanvasDraft {
  width: Side
  height: Side
  // The unit the fields show.
  unit: Unit
  dpi: number
  background: string
  ratio: Ratio | null
  // The preset the settings came from, kept while they are edited.
  base: Preset | null
}

const STEP = 10n ** BigInt(DECIMALS)

export function fromPreset(p: Preset): CanvasDraft {
  return {
    width: { value: p.width, unit: p.unit },
    height: { value: p.height, unit: p.heightUnit ?? p.unit },
    unit: p.view ?? p.unit,
    dpi: p.dpi,
    background: p.background,
    ratio: null,
    base: p,
  }
}

// The settings as they are stored in a preset: sizes as entered, plus the
// unit being shown.
export function settings(d: CanvasDraft): PresetSettings {
  return {
    width: d.width.value,
    height: d.height.value,
    unit: d.width.unit,
    ...(d.height.unit !== d.width.unit ? { heightUnit: d.height.unit } : {}),
    ...(d.unit !== d.width.unit ? { view: d.unit } : {}),
    dpi: d.dpi,
    background: d.background,
  }
}

export function sameSettings(a: PresetSettings, b: PresetSettings) {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.unit === b.unit &&
    (a.heightUnit ?? a.unit) === (b.heightUnit ?? b.unit) &&
    (a.view ?? a.unit) === (b.view ?? b.unit) &&
    a.dpi === b.dpi &&
    a.background.toLowerCase() === b.background.toLowerCase()
  )
}
export function edited(d: CanvasDraft) {
  return !!d.base && !sameSettings(settings(d), d.base)
}

export const check = (d: CanvasDraft) => inspect(settings(d))

export function shown(d: CanvasDraft, axis: Axis) {
  return convert(d[axis].value, d[axis].unit, d.unit, d.dpi)
}
// Text for a field: as entered in the entered unit, rounded when converted.
export function shownText(d: CanvasDraft, axis: Axis) {
  const { value, unit } = d[axis]
  if (unit !== d.unit) return format(shown(d, axis), d.unit)
  return Number.isFinite(value) ? String(value) : ''
}
export function printSize(d: CanvasDraft) {
  if (d.unit !== 'px')
    return `${shownText(d, 'width')} × ${shownText(d, 'height')} ${d.unit}`
  // In pixels, the print size follows from the whole pixels.
  const { width, height } = check(d)
  const mm = (px: number) => format(convert(px, 'px', 'mm', d.dpi), 'mm')
  return `${mm(width)} × ${mm(height)} mm`
}

// The length of a side in a unit shared by both sides, without rounding.
function length({ value, unit }: Side, density: bigint) {
  const size = scaled(value)
  if (!size) return null
  return unit === 'px'
    ? size * 254n * STEP
    : size * INCHES[unit].num * (254n / INCHES[unit].den) * density
}
function currentRatio(d: CanvasDraft): Ratio | null {
  if (d.unit === 'px') {
    const { width, height } = check(d)
    return width >= 1 && height >= 1
      ? { width: BigInt(width), height: BigInt(height), pixels: true }
      : null
  }
  const density = scaled(d.dpi)
  const width = density && length(d.width, density)
  const height = density && length(d.height, density)
  return width && height ? { width, height, pixels: false } : null
}
export const canLock = (d: CanvasDraft) => !!d.ratio || !!currentRatio(d)
export function toggleLock(d: CanvasDraft): CanvasDraft {
  return { ...d, ratio: d.ratio ? null : currentRatio(d) }
}

export function setUnit(d: CanvasDraft, unit: Unit): CanvasDraft {
  return { ...d, unit }
}

// Changes one side. The other side stays exactly as it was entered, unless
// the ratio is locked.
export function setSide(
  d: CanvasDraft,
  axis: Axis,
  value: number,
): CanvasDraft {
  let ratio = d.ratio
  // Pixel edits work on whole pixels, not on the fractions behind them.
  if (ratio && !ratio.pixels && d.unit === 'px')
    ratio = currentRatio(d) ?? ratio
  const next = { ...d, ratio, [axis]: { value, unit: d.unit } }
  const size = scaled(value)
  if (!ratio || !size) return next
  const other = axis === 'width' ? 'height' : 'width'
  const partner =
    d.unit === 'px'
      ? Number(divRound(size * ratio[other], ratio[axis] * STEP))
      : Number(divRound(size * ratio[other], ratio[axis])) / Number(STEP)
  return { ...next, [other]: { value: partner, unit: d.unit } }
}

// With pixels shown, a new resolution keeps the pixels. With a physical
// unit shown, it keeps the print size.
export function setDpi(d: CanvasDraft, dpi: number): CanvasDraft {
  const keep = (side: Side): Side => {
    if ((side.unit === 'px') === (d.unit === 'px')) return side
    const value = convert(side.value, side.unit, d.unit, d.dpi)
    return Number.isNaN(value) ? side : { value, unit: d.unit }
  }
  return { ...d, width: keep(d.width), height: keep(d.height), dpi }
}

export function swap(d: CanvasDraft): CanvasDraft {
  return {
    ...d,
    width: d.height,
    height: d.width,
    ratio: d.ratio && {
      ...d.ratio,
      width: d.ratio.height,
      height: d.ratio.width,
    },
  }
}
export function orientation(d: CanvasDraft) {
  const { width, height } = check(d)
  return width > height ? 'landscape' : height > width ? 'portrait' : null
}
export function orient(
  d: CanvasDraft,
  to: 'portrait' | 'landscape',
): CanvasDraft {
  const now = orientation(d)
  return now && now !== to ? swap(d) : d
}
