import type { Point } from '../../../editor/geometry'
import {
  MAX_ZOOM,
  MIN_ZOOM,
  type ViewState,
} from '../../../editor/viewport/view-transform'

// Closer fingers count as this far apart, in CSS pixels. Otherwise a tiny movement
// would change the zoom by a large factor.
export const SMALLEST_DISTANCE = 24

// Every move is calculated from here, so rounding never adds up and a slow gesture ends
// where a fast one does. Points are relative to the middle of the viewport.
export interface TwoFingerStart {
  view: ViewState
  middle: Point
  distance: number
  // A large canvas can be fitted below the usual limit. A gesture that begins there may
  // return to where it began, until it has reached the usual limit once.
  lowest: number
}

const middleOf = ([a, b]: readonly [Point, Point]): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
})
const distanceOf = ([a, b]: readonly [Point, Point]) =>
  Math.max(SMALLEST_DISTANCE, Math.hypot(a.x - b.x, a.y - b.y))

export const startTwoFingers = (
  view: ViewState,
  fingers: readonly [Point, Point],
): TwoFingerStart => ({
  view,
  middle: middleOf(fingers),
  distance: distanceOf(fingers),
  lowest: Math.min(MIN_ZOOM, view.zoom),
})

// Use the returned start for the next move.
export function moveTwoFingers(
  start: TwoFingerStart,
  fingers: readonly [Point, Point],
): { view: ViewState; start: TwoFingerStart } {
  const { view, middle } = start
  const now = middleOf(fingers)
  const wanted = (view.zoom * distanceOf(fingers)) / start.distance
  const zoom = Math.min(MAX_ZOOM, Math.max(start.lowest, wanted))
  // The limited zoom, so the point between the fingers stays there at a limit too.
  const factor = zoom / view.zoom
  return {
    view: {
      ...view,
      zoom,
      x: now.x - factor * (middle.x - view.x),
      y: now.y - factor * (middle.y - view.y),
    },
    start: zoom >= MIN_ZOOM ? { ...start, lowest: MIN_ZOOM } : start,
  }
}
