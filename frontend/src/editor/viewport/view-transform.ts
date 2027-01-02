import type { Point, Rect, Size } from '../geometry'

export const MIN_ZOOM = 5
export const MAX_ZOOM = 600
// Free space around a fitted canvas, for both sides together.
const FIT_MARGIN = 48

const WHEEL_LINE = 16
// A common wheel step reports 100 px.
const WHEEL_ZOOM_PER_100_PX = Math.log(1.1)
// Browsers report a trackpad pinch as a wheel with Ctrl and much smaller distances.
const PINCH_ZOOM_PER_100_PX = 1
const LARGEST_WHEEL_STEP = Math.log(1.25)

// How a document is shown. It never changes the document.
export interface ViewState {
  // In percent, with fractions.
  zoom: number
  // From the middle of the viewport to the middle of the canvas, so the picture keeps
  // its place when the viewport changes its size.
  x: number
  y: number
  // In degrees, above -180 up to 180.
  rotation: number
  // Swap left and right, or top and bottom, on the screen, whatever the rotation.
  mirrorX: boolean
  mirrorY: boolean
}

// As in CSS: x' = a·x + c·y + e, y' = b·x + d·y + f.
export type Matrix = readonly [
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
]

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value))

function normalAngle(degrees: number) {
  const turned = degrees % 360
  if (turned > 180) return turned - 360
  // Adding 0 turns -0 into 0.
  return (turned <= -180 ? turned + 360 : turned) + 0
}

// Exact at quarter turns, where Math.cos(Math.PI / 2) is not 0 and the canvas would
// lie a little beside whole pixels.
function direction(degrees: number) {
  const quarter = normalAngle(degrees) / 90
  if (Number.isInteger(quarter))
    return {
      cos: quarter === 0 ? 1 : Math.abs(quarter) === 2 ? -1 : 0,
      sin: quarter === 1 ? 1 : quarter === -1 ? -1 : 0,
    }
  const angle = (degrees * Math.PI) / 180
  return { cos: Math.cos(angle), sin: Math.sin(angle) }
}

// Scale, rotation and mirroring without the position: what a distance in the document
// becomes on the screen.
function linearPart(view: ViewState) {
  const { cos, sin } = direction(view.rotation)
  const scale = view.zoom / 100
  const mirrorX = view.mirrorX ? -scale : scale
  const mirrorY = view.mirrorY ? -scale : scale
  return {
    a: mirrorX * cos,
    b: mirrorY * sin,
    c: -mirrorX * sin,
    d: mirrorY * cos,
  }
}

// From document pixels to CSS pixels of the viewport, whose top left corner is 0, 0.
export function viewMatrix(
  view: ViewState,
  canvas: Size,
  viewport: Size,
): Matrix {
  const { a, b, c, d } = linearPart(view)
  const middle = { x: canvas.width / 2, y: canvas.height / 2 }
  return [
    a,
    b,
    c,
    d,
    viewport.width / 2 + view.x - a * middle.x - c * middle.y,
    viewport.height / 2 + view.y - b * middle.x - d * middle.y,
  ]
}

export function invert(matrix: Matrix): Matrix {
  const { a, b, c, d, e, f } = new DOMMatrix([...matrix]).inverse()
  return [a, b, c, d, e, f]
}

export function mapPoint([a, b, c, d, e, f]: Matrix, { x, y }: Point): Point {
  return { x: a * x + c * y + e, y: b * x + d * y + f }
}

// In the commands below, `at` is relative to the middle of the viewport. What the
// screen shows there stays there.

export function zoomTo(view: ViewState, percent: number, at: Point): ViewState {
  // Fitting a large canvas can go below the limit. Nothing goes lower from there.
  const zoom = clamp(percent, Math.min(MIN_ZOOM, view.zoom), MAX_ZOOM)
  const factor = zoom / view.zoom
  return {
    ...view,
    zoom,
    x: at.x - factor * (at.x - view.x),
    y: at.y - factor * (at.y - view.y),
  }
}

export const zoomAt = (view: ViewState, factor: number, at: Point) =>
  zoomTo(view, view.zoom * factor, at)

// A single mirror reverses the direction in which a rotation is seen.
const seenDirection = ({ mirrorX, mirrorY }: ViewState) =>
  mirrorX === mirrorY ? 1 : -1

// The rotation as it is seen on the screen, clockwise.
export const shownAngle = (view: ViewState) =>
  normalAngle(view.rotation * seenDirection(view))

// Positive degrees turn the picture clockwise on the screen, also when it is mirrored.
export function turnAt(view: ViewState, degrees: number, at: Point): ViewState {
  const { cos, sin } = direction(degrees)
  const x = view.x - at.x
  const y = view.y - at.y
  return {
    ...view,
    rotation: normalAngle(view.rotation + degrees * seenDirection(view)),
    x: at.x + cos * x - sin * y,
    y: at.y + sin * x + cos * y,
  }
}

export function mirrorAt(view: ViewState, axis: 'x' | 'y', at: Point) {
  return axis === 'x'
    ? { ...view, mirrorX: !view.mirrorX, x: 2 * at.x - view.x }
    : { ...view, mirrorY: !view.mirrorY, y: 2 * at.y - view.y }
}

export function centreOn(
  view: ViewState,
  canvas: Size,
  point: Point,
): ViewState {
  const { a, b, c, d } = linearPart(view)
  const x = point.x - canvas.width / 2
  const y = point.y - canvas.height / 2
  return { ...view, x: -(a * x + c * y), y: -(b * x + d * y) }
}

// Shows the whole canvas in the middle, at most at its full size. Keeps rotation and
// mirroring.
export function fitView(
  view: ViewState,
  canvas: Size,
  viewport: Size,
): ViewState {
  const { cos, sin } = direction(view.rotation)
  const width = canvas.width * Math.abs(cos) + canvas.height * Math.abs(sin)
  const height = canvas.width * Math.abs(sin) + canvas.height * Math.abs(cos)
  const scale = Math.min(
    1,
    Math.max(1, viewport.width - FIT_MARGIN) / width,
    Math.max(1, viewport.height - FIT_MARGIN) / height,
  )
  // With its edges on whole pixels, an upright canvas at full size stays sharp.
  const toWholePixel = (space: number, side: number) => {
    const edge = (space - side * scale) / 2
    return Math.round(edge) - edge
  }
  const upright = cos === 0 || sin === 0
  return {
    ...view,
    zoom: 100 * scale,
    x: upright ? toWholePixel(viewport.width, width) : 0,
    y: upright ? toWholePixel(viewport.height, height) : 0,
  }
}

// Keeps the artwork at its place on the screen when the canvas becomes `bounds`, given
// in pixels of the present canvas.
export function afterBounds(
  view: ViewState,
  canvas: Size,
  bounds: Rect,
): ViewState {
  const { a, b, c, d } = linearPart(view)
  const x = bounds.x + (bounds.width - canvas.width) / 2
  const y = bounds.y + (bounds.height - canvas.height) / 2
  return { ...view, x: view.x + a * x + c * y, y: view.y + b * x + d * y }
}

const corners = ({ width, height }: Size): [Point, Point, Point, Point] => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: height },
  { x: 0, y: height },
]

// The corners of the viewport in the document: top left, top right, bottom right,
// bottom left.
export function visibleCorners(
  inverse: Matrix,
  viewport: Size,
): [Point, Point, Point, Point] {
  const [a, b, c, d] = corners(viewport)
  return [
    mapPoint(inverse, a),
    mapPoint(inverse, b),
    mapPoint(inverse, c),
    mapPoint(inverse, d),
  ]
}

// Two rectangles do not overlap if all of one lies beyond a side of the other. One of
// them is turned, so the sides of both are tried, each in its own coordinates.
export function isCanvasVisible(
  view: ViewState,
  canvas: Size,
  viewport: Size,
): boolean {
  const matrix = viewMatrix(view, canvas, viewport)
  const inverse = invert(matrix)
  const reaches = (map: Matrix, from: Size, into: Size) => {
    const points = corners(from).map((point) => mapPoint(map, point))
    const xs = points.map(({ x }) => x)
    const ys = points.map(({ y }) => y)
    return (
      Math.max(...xs) > 0 &&
      Math.min(...xs) < into.width &&
      Math.max(...ys) > 0 &&
      Math.min(...ys) < into.height
    )
  }
  return reaches(matrix, canvas, viewport) && reaches(inverse, viewport, canvas)
}

// By how much a wheel event multiplies the zoom. It follows the reported distance, so
// a wheel and a trackpad feel alike.
export function wheelFactor(
  event: { deltaY: number; deltaMode: number; ctrlKey: boolean },
  viewportHeight: number,
): number {
  const unit = [1, WHEEL_LINE, viewportHeight][event.deltaMode] ?? 1
  const speed = event.ctrlKey ? PINCH_ZOOM_PER_100_PX : WHEEL_ZOOM_PER_100_PX
  const step = (-event.deltaY * unit * speed) / 100
  if (step >= LARGEST_WHEEL_STEP) return 1.25
  if (step <= -LARGEST_WHEEL_STEP) return 1 / 1.25
  return Math.exp(step)
}
