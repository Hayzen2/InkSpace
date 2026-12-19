import { MAX_DIMENSION } from './model'
import { density } from './png'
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
  unit: Unit
  dpi: number
}
export interface Preset extends Dimensions, CanvasSetup {
  name: string
  id: string
  category: Category
}
export const resolutions = [72, 96, 150, 300, 350, 600]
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
export const catalog = [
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
    ['A3', 297, 420, 'mm'],
    ['A4', 210, 297, 'mm'],
    ['A5', 148, 210, 'mm'],
    ['A6', 105, 148, 'mm'],
    ['B5 · ISO', 176, 250, 'mm'],
    ['US Letter', 8.5, 11, 'in'],
    ['US Legal', 8.5, 14, 'in'],
    ['Tabloid', 11, 17, 'in'],
    ['Photo', 10, 15, 'cm'],
    ['Postcard', 4, 6, 'in'],
  ]),
  ...group('Digital', [
    ['HD · 720p', 1280, 720],
    ['Full HD', 1920, 1080],
    ['QHD', 2560, 1440],
    ['4K UHD', 3840, 2160],
    ['5K', 5120, 2880],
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
    ['Manga manuscript · B4', 257, 364, 'mm', 600],
    ['Webtoon panel', 800, 1280, 'px', 72],
    ['Webtoon strip', 800, 4000, 'px', 72],
    ['Long webtoon', 800, 10000, 'px', 72],
  ]),
  ...group('Custom', [['Custom size', 1280, 800]]),
]
function scale(unit: Unit, dpi: number) {
  return unit === 'px'
    ? 1
    : dpi / (unit === 'in' ? 1 : unit === 'cm' ? 2.54 : 25.4)
}
export function convert(value: number, from: Unit, to: Unit, dpi: number) {
  const converted = (value * scale(from, dpi)) / scale(to, dpi)
  return to === 'px' ? Math.round(converted) : Number(converted.toFixed(8))
}
export function inspect(d: Dimensions) {
  const { dpi, unit } = d
  const width = convert(d.width, unit, 'px', dpi),
    height = convert(d.height, unit, 'px', dpi)
  const count = width * height
  const mib = (count * 4) / 1024 ** 2
  let error = ''
  if (!Number.isFinite(dpi) || dpi <= 0)
    error = 'Enter a DPI greater than zero.'
  else if (!density(dpi))
    error = 'This resolution is outside the supported PNG density range.'
  else if (![width, height].every((x) => Number.isFinite(x) && x >= 1))
    error = 'Width and height must each produce at least 1 px.'
  else if (
    unit === 'px' &&
    (!Number.isInteger(d.width) || !Number.isInteger(d.height))
  )
    error = 'Pixel dimensions must be whole numbers.'
  else if (width > MAX_DIMENSION || height > MAX_DIMENSION)
    error =
      'Maximum ' +
      MAX_DIMENSION +
      ' px per side. Reduce the size' +
      (unit === 'px' ? '.' : ' or DPI.')
  return { width, height, count, mib, error }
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
