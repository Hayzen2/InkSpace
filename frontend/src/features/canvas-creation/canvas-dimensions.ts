import { MAX_DIMENSION } from '../../editor/document/drawing-document'
export const units = ['px', 'mm', 'cm', 'in'] as const
export type Unit = (typeof units)[number]
export const categories = [
  'Illustration',
  'Print',
  'Digital',
  'Social Media',
  'Comic & Manga',
  'Custom',
  'Saved Presets',
  'Recent',
] as const
export type Category = (typeof categories)[number]
export interface CanvasSetup {
  dpi: number
  background: string
}
export interface Dimensions {
  width: number
  height: number
  // The unit of the width, and of the height unless `heightUnit` is set. The
  // sides differ only when the user entered them in different units. Both
  // stay as entered, because a converted copy can round to another pixel.
  unit: Unit
  heightUnit?: Unit
  dpi: number
}
export interface PresetSettings extends Dimensions, CanvasSetup {
  // The unit the user was looking at, when it is not `unit`.
  view?: Unit
}
export interface Preset extends PresetSettings {
  name: string
  id: string
  category: Category
  // Shown when the preset is selected.
  note?: string
}
export const resolutions = [72, 96, 150, 300, 350, 600]
export const MIN_DPI = 1
export const MAX_DPI = 2400
type Entry = [string, number, number, Unit?, number?]
function group(category: Category, entries: Entry[]): Preset[] {
  return entries.map(
    ([name, width, height, unit = 'px', dpi = unit === 'px' ? 96 : 300]) => ({
      id: category + '/' + name,
      name,
      category,
      width,
      height,
      unit,
      dpi,
      background: '#ffffff',
    }),
  )
}
// The highest round resolution at which the largest paper formats still fit
// the canvas size limit.
const LARGE_PRINT_DPI = 240
// Saved lists refer to presets by id, so an id stays when a name changes.
const RENAMED: Record<string, Pick<Preset, 'name' | 'note'>> = {
  'Comic & Manga/Manga manuscript · B4': {
    name: 'Manga draft · B4',
    note: 'Draft resolution. Production manuscripts usually need 600 DPI, which is larger than a canvas can be here.',
  },
}
export const catalog: Preset[] = [
  ...group('Illustration', [
    ['Landscape', 1280, 800],
    ['Square', 1600, 1600],
    ['Portrait', 1200, 1600],
    ['Storybook', 2400, 3000, 'px', 300],
    ['Concept art', 3200, 1800, 'px', 300],
    ['Panorama', 3840, 1600],
    ['Large square', 4096, 4096, 'px', 300],
  ]),
  ...group('Print', [
    ['A3', 297, 420, 'mm', LARGE_PRINT_DPI],
    ['A4', 210, 297, 'mm'],
    ['A5', 148, 210, 'mm'],
    ['A6', 105, 148, 'mm'],
    ['B5 · ISO', 176, 250, 'mm'],
    ['US Letter', 8.5, 11, 'in'],
    ['US Legal', 8.5, 14, 'in', LARGE_PRINT_DPI],
    ['Tabloid', 11, 17, 'in', LARGE_PRINT_DPI],
    ['Photo', 10, 15, 'cm'],
    ['Postcard', 4, 6, 'in'],
  ]),
  ...group('Digital', [
    ['HD · 720p', 1280, 720],
    ['Full HD', 1920, 1080],
    ['QHD', 2560, 1440],
    ['4K UHD', 3840, 2160],
    ['Tablet · 4:3', 2048, 1536],
    ['Desktop · 16:10', 2560, 1600],
    ['Ultrawide', 3440, 1440],
  ]),
  ...group('Social Media', [
    ['Square post · 1:1', 1080, 1080],
    ['Portrait post · 4:5', 1080, 1350],
    ['Story / Reel · 9:16', 1080, 1920],
    ['Video thumbnail · 16:9', 1280, 720],
    ['Channel banner', 2560, 1440],
    ['Link preview', 1200, 630],
  ]),
  ...group('Comic & Manga', [
    ['US comic', 6.625, 10.25, 'in'],
    ['Manga · B5 JIS', 182, 257, 'mm', 350],
    ['Manga · A5', 148, 210, 'mm', 350],
    ['Manga manuscript · B4', 257, 364, 'mm', LARGE_PRINT_DPI],
    ['Webtoon panel', 800, 1280, 'px', 72],
    ['Webtoon strip', 800, 4000, 'px', 72],
  ]),
  ...group('Custom', [['Custom size', 1280, 800]]),
].map((p) => ({ ...p, ...RENAMED[p.id] }))
export const DECIMALS = 8
const STEP = 10n ** BigInt(DECIMALS)
// Values above this are refused before converting. Up to here, a number
// reproduces every value with eight decimals exactly.
const LARGEST = 1_000_000
// One unit is num / den inches, in whole numbers: 1 in = 25.4 mm.
export const INCHES = {
  in: { num: 1n, den: 1n },
  cm: { num: 100n, den: 254n },
  mm: { num: 10n, den: 254n },
} as const

// The value as a whole number of 0.00000001 steps, or null when it cannot
// be written that way: not finite, negative, too large or more decimals.
// Sizes are calculated from these digits, not from floating point, where
// an exact half pixel can land on either side of the half.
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
// Rounds a converted size for reading. The full value is kept elsewhere.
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
// Checks settings without looking at memory, which depends on the device.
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
  if (!(d.dpi >= MIN_DPI && d.dpi <= MAX_DPI))
    return result(`Enter a DPI from ${MIN_DPI} to ${MAX_DPI}.`, 'dpi')
  if (scaled(d.dpi) === null)
    return result(`Use at most ${DECIMALS} decimal places for DPI.`, 'dpi')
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
