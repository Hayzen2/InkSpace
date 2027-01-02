import type { Background } from '../editor/document/document-state'

export type BackgroundMode = 'White' | 'Transparent' | 'Custom'
export const backgroundModes: BackgroundMode[] = [
  'White',
  'Transparent',
  'Custom',
]
// Paper white, until the user picks another color.
export const FIRST_COLOR = '#f7f4ee'
const WHITE = '#ffffff'

export function modeOf(background: string): BackgroundMode {
  if (background === 'transparent') return 'Transparent'
  return background.toLowerCase() === WHITE ? 'White' : 'Custom'
}
export function backgroundOf(mode: BackgroundMode, color: string): Background {
  if (mode === 'White') return WHITE
  return mode === 'Transparent' ? 'transparent' : (color as Background)
}
