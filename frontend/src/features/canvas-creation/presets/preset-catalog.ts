import type { Dimensions, Unit } from '../../../shared/canvas-dimensions'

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

export interface PresetSettings extends Dimensions {
  background: string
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

type Entry = [string, number, number, Unit?, number?]

function inCategory(category: Category, entries: Entry[]): Preset[] {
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
  ...inCategory('Illustration', [
    ['Landscape', 1280, 800],
    ['Square', 1600, 1600],
    ['Portrait', 1200, 1600],
    ['Storybook', 2400, 3000, 'px', 300],
    ['Concept art', 3200, 1800, 'px', 300],
    ['Panorama', 3840, 1600],
    ['Large square', 4096, 4096, 'px', 300],
  ]),
  ...inCategory('Print', [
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
  ...inCategory('Digital', [
    ['HD · 720p', 1280, 720],
    ['Full HD', 1920, 1080],
    ['QHD', 2560, 1440],
    ['4K UHD', 3840, 2160],
    ['Tablet · 4:3', 2048, 1536],
    ['Desktop · 16:10', 2560, 1600],
    ['Ultrawide', 3440, 1440],
  ]),
  ...inCategory('Social Media', [
    ['Square post · 1:1', 1080, 1080],
    ['Portrait post · 4:5', 1080, 1350],
    ['Story / Reel · 9:16', 1080, 1920],
    ['Video thumbnail · 16:9', 1280, 720],
    ['Channel banner', 2560, 1440],
    ['Link preview', 1200, 630],
  ]),
  ...inCategory('Comic & Manga', [
    ['US comic', 6.625, 10.25, 'in'],
    ['Manga · B5 JIS', 182, 257, 'mm', 350],
    ['Manga · A5', 148, 210, 'mm', 350],
    ['Manga manuscript · B4', 257, 364, 'mm', LARGE_PRINT_DPI],
    ['Webtoon panel', 800, 1280, 'px', 72],
    ['Webtoon strip', 800, 4000, 'px', 72],
  ]),
  ...inCategory('Custom', [['Custom size', 1280, 800]]),
].map((p) => ({ ...p, ...RENAMED[p.id] }))
