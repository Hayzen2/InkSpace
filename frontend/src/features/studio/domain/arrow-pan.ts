import type { Point } from '../../../editor/geometry'

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}
const NEAR = 0.1
const FAR = 0.5

type Key = Pick<
  KeyboardEvent,
  'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'
>

// How far an arrow key moves the view, as a share of the visible area. Null for any
// other key, and for combinations that belong to the browser.
export function arrowShare(event: Key): Point | null {
  const arrow = ARROWS[event.key]
  if (!arrow || event.ctrlKey || event.metaKey || event.altKey) return null
  const share = event.shiftKey ? FAR : NEAR
  return { x: arrow.x * share, y: arrow.y * share }
}
