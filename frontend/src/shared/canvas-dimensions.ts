import { MAX_DIMENSION } from '../editor/document/drawing-document'
import type { Size } from '../editor/geometry'

export const units = ['px', 'mm', 'cm', 'in'] as const

export type Unit = (typeof units)[number]

export interface Dimensions {
  width: number
  height: number
  // The unit of the width, and of the height unless `heightUnit` is set. Sides
  // stay as entered, because a converted copy can round to another pixel.
  unit: Unit
  heightUnit?: Unit
  dpi: number
}
export const resolutions = [72, 96, 150, 300, 350, 600]
export const MIN_DPI = 1
export const MAX_DPI = 2400
export const DECIMALS = 8
const STEP = 10n ** BigInt(DECIMALS)
// Up to here, a number holds every value with eight decimals exactly.
const LARGEST = 1_000_000

// One unit is num / den inches, in whole numbers: 1 in = 25.4 mm.
export const INCHES = {
  in: { num: 1n, den: 1n },
  cm: { num: 100n, den: 254n },
  mm: { num: 10n, den: 254n },
} as const

// The value as a whole number of 0.00000001 steps, or null when it cannot be

// written that way. Floating point could round an exact half pixel either way.
export function scaled(value: number): bigint | null {
  if (!Number.isFinite(value) || value < 0 || value > LARGEST) return null
  const text = value.toFixed(DECIMALS)
  return Number(text) === value ? BigInt(text.replace('.', '')) : null
}

// The nearest whole number; exact halves go up.
export function divRound(a: bigint, b: bigint): bigint {
  return (2n * a + b) / (2n * b)
}

// Converts a size, rounding once: to a whole pixel, or to eight decimals.

// Returns NaN for a size or resolution that cannot be converted.
export function convert(value: number, from: Unit, to: Unit, dpi: number) {
  const size = scaled(value)
  if (size === null) return NaN
  if (from === to) return from === 'px' ? Number(divRound(size, STEP)) : value
  const density = scaled(dpi)
  if (!density) return NaN
  let a = size
  let b = STEP
  if (from === 'px') b *= density
  else {
    a *= INCHES[from].num
    b *= INCHES[from].den
  }
  if (to === 'px') return Number(divRound(a * density, b * STEP))
  if (from === 'px') a *= STEP
  return (
    Number(divRound(a * INCHES[to].den * STEP, b * INCHES[to].num)) /
    Number(STEP)
  )
}

const SHOWN_DECIMALS = { px: 0, mm: 2, cm: 3, in: 4 } as const

// Rounds a converted size for reading only.
export function format(value: number, unit: Unit) {
  return Number.isFinite(value)
    ? String(Number(value.toFixed(SHOWN_DECIMALS[unit])))
    : ''
}

export function sizeText(d: Dimensions) {
  const other = d.heightUnit ?? d.unit
  return other === d.unit
    ? `${d.width} × ${d.height} ${d.unit}`
    : `${d.width} ${d.unit} × ${d.height} ${other}`
}

export type Field = 'width' | 'height' | 'dpi'

export interface Inspection {
  width: number
  height: number
  count: number
  mib: number
  error: string
  // The field the error is about.
  field: Field | null
}

function sideError(name: 'width' | 'height', value: number, unit: Unit) {
  const title = name === 'width' ? 'Width' : 'Height'
  if (Number.isNaN(value)) return `Enter a ${name}.`
  if (value > LARGEST) return tooLarge(title, unit)
  if (value < 0) return `${title} must be at least 1 px.`
  if (scaled(value) === null)
    return `Use at most ${DECIMALS} decimal places for ${name}.`
  if (unit === 'px' && !Number.isInteger(value))
    return `${title} in pixels must be a whole number.`
  return ''
}

function tooLarge(title: string, unit: Unit) {
  return `${title} is over the maximum of ${MAX_DIMENSION} px. Reduce the size${unit === 'px' ? '.' : ' or DPI.'}`
}

// Empty for a resolution that a canvas and an exported PNG can have.
export function dpiError(dpi: number): string {
  if (!(dpi >= MIN_DPI && dpi <= MAX_DPI))
    return `Enter a DPI from ${MIN_DPI} to ${MAX_DPI}.`
  if (scaled(dpi) === null)
    return `Use at most ${DECIMALS} decimal places for DPI.`
  return ''
}

// Does not check memory, which depends on the device.
export function inspect(d: Dimensions): Inspection {
  const units = { width: d.unit, height: d.heightUnit ?? d.unit }
  const width = convert(d.width, units.width, 'px', d.dpi)
  const height = convert(d.height, units.height, 'px', d.dpi)
  const count = width * height
  const result = (error = '', field: Field | null = null) => ({
    width,
    height,
    count,
    mib: (count * 4) / 1024 ** 2,
    error,
    field,
  })
  const problem = dpiError(d.dpi)
  if (problem) return result(problem, 'dpi')
  const sides = { width, height }
  for (const name of ['width', 'height'] as const) {
    const title = name === 'width' ? 'Width' : 'Height'
    const error =
      sideError(name, d[name], units[name]) ||
      (sides[name] < 1 ? `${title} must be at least 1 px.` : '') ||
      (sides[name] > MAX_DIMENSION ? tooLarge(title, units[name]) : '')
    if (error) return result(error, name)
  }
  return result()
}

export function ratio(w: number, h: number) {
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1)
    return ''
  let a = w,
    b = h
  while (b) {
    const r = a % b
    a = b
    b = r
  }
  return w / a + ':' + h / a
}

// How large the pixels are printed. Empty without a usable resolution.
export function printSizeText({ width, height }: Size, dpi: number): string {
  if (!(dpi > 0 && Number.isFinite(dpi))) return ''
  const side = (pixels: number) => format((pixels / dpi) * 25.4, 'mm')
  return `${side(width)} × ${side(height)} mm`
}
