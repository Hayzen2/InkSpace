import type { Point, Rect, Size } from '../../../editor/geometry'
import type { Matrix } from '../../../editor/viewport/view-transform'
import { lockedSize } from './canvas-resize'

// Compass points of the document, whichever way the view is turned.
export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
// Top left, top right, bottom right and bottom left of the frame, on the screen.
export type Corners = readonly [Point, Point, Point, Point]

const REACH = { touch: 22, pen: 12, mouse: 12 }
// A shorter side would bring the handles of two corners into one reach.
const ROOM_FOR_CORNERS = 88
const ROOM_FOR_SIDES = 132
const OUTWARD = 22

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value))

// A size with the ratio that fits into `most`. The leading side follows the wish.
function fittingSize(
  ratio: Size,
  leading: 'width' | 'height',
  wish: number,
  most: Size,
): Size {
  const other = leading === 'width' ? 'height' : 'width'
  const size = lockedSize(
    ratio,
    leading,
    clamp(Math.round(wish), 1, most[leading]),
  )
  return size[other] <= most[other]
    ? size
    : lockedSize(ratio, other, most[other])
}

// `to` is where the pointer wants the dragged corner or side, in document pixels.
export function dragHandle(
  start: Rect,
  handle: Handle,
  to: Point,
  canvas: Size,
  ratio: Size | null,
): Rect {
  const west = handle.includes('w')
  const north = handle.includes('n')
  const east = handle.includes('e')
  const south = handle.includes('s')
  const right = start.x + start.width
  const bottom = start.y + start.height
  if (!ratio) {
    const x = west ? clamp(Math.round(to.x), 0, right - 1) : start.x
    const y = north ? clamp(Math.round(to.y), 0, bottom - 1) : start.y
    return {
      x,
      y,
      width: (east ? clamp(Math.round(to.x), x + 1, canvas.width) : right) - x,
      height:
        (south ? clamp(Math.round(to.y), y + 1, canvas.height) : bottom) - y,
    }
  }
  // A side that is not dragged grows evenly from its middle, up to the nearer edge.
  const middle = {
    x: start.x + start.width / 2,
    y: start.y + start.height / 2,
  }
  const most = {
    width: west
      ? right
      : east
        ? canvas.width - start.x
        : 2 * Math.min(middle.x, canvas.width - middle.x),
    height: north
      ? bottom
      : south
        ? canvas.height - start.y
        : 2 * Math.min(middle.y, canvas.height - middle.y),
  }
  const wish = {
    width: west ? right - to.x : to.x - start.x,
    height: north ? bottom - to.y : to.y - start.y,
  }
  const widthLeads =
    west || east
      ? !(north || south) ||
        wish.width * ratio.height >= wish.height * ratio.width
      : false
  const leading = widthLeads ? 'width' : 'height'
  const { width, height } = fittingSize(ratio, leading, wish[leading], most)
  return {
    x: west ? right - width : east ? start.x : Math.ceil(middle.x - width / 2),
    y: north
      ? bottom - height
      : south
        ? start.y
        : Math.ceil(middle.y - height / 2),
    width,
    height,
  }
}

export function moveFrame(start: Rect, by: Point, canvas: Size): Rect {
  return {
    ...start,
    x: clamp(Math.round(start.x + by.x), 0, canvas.width - start.width),
    y: clamp(Math.round(start.y + by.y), 0, canvas.height - start.height),
  }
}

// A typed position moves the frame. A typed size keeps its left and top edge.
export function typedFrame(
  frame: Rect,
  field: keyof Rect,
  value: number,
  canvas: Size,
  ratio: Size | null,
): Rect {
  if (field === 'x' || field === 'y') {
    const by = { x: 0, y: 0, [field]: value - frame[field] }
    return moveFrame(frame, by, canvas)
  }
  const most = {
    width: canvas.width - frame.x,
    height: canvas.height - frame.y,
  }
  return ratio
    ? { ...frame, ...fittingSize(ratio, field, value, most) }
    : { ...frame, [field]: clamp(Math.round(value), 1, most[field]) }
}

const between = (a: Point, b: Point): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
})
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const direction = (from: Point, to: Point): Point => {
  const length = gap(from, to) || 1
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
}

function sidesOf([topLeft, topRight, , bottomLeft]: Corners) {
  return {
    along: direction(topLeft, topRight),
    down: direction(topLeft, bottomLeft),
    width: gap(topLeft, topRight),
    height: gap(topLeft, bottomLeft),
  }
}
const isSmall = ({ width, height }: { width: number; height: number }) =>
  Math.min(width, height) < ROOM_FOR_CORNERS

// The middle of each handle on the screen. The order decides between handles that are
// equally near.
export function handlesOf(corners: Corners): { handle: Handle; at: Point }[] {
  const [topLeft, topRight, bottomRight, bottomLeft] = corners
  const sides = sidesOf(corners)
  const { along, down } = sides
  const outward = isSmall(sides) ? OUTWARD : 0
  const place = (handle: Handle, from: Point, x: number, y: number) => ({
    handle,
    at: {
      x: from.x + (along.x * x + down.x * y) * outward,
      y: from.y + (along.y * x + down.y * y) * outward,
    },
  })
  const handles = [
    place('se', bottomRight, 1, 1),
    place('sw', bottomLeft, -1, 1),
    place('nw', topLeft, -1, -1),
    place('ne', topRight, 1, -1),
  ]
  const wide = sides.width >= ROOM_FOR_SIDES
  const tall = sides.height >= ROOM_FOR_SIDES
  if (wide) handles.push(place('s', between(bottomLeft, bottomRight), 0, 1))
  if (tall) handles.push(place('e', between(topRight, bottomRight), 1, 0))
  if (wide) handles.push(place('n', between(topLeft, topRight), 0, -1))
  if (tall) handles.push(place('w', between(topLeft, bottomLeft), -1, 0))
  return handles
}

// What a press on the screen takes hold of. Null beside the frame.
export function targetAt(
  corners: Corners,
  press: Point,
  pointer: 'touch' | 'mouse' | 'pen',
): Handle | 'move' | null {
  const sides = sidesOf(corners)
  const targets: { handle: Handle | 'move'; at: Point }[] = handlesOf(corners)
  // The handles around a small frame leave no room to press inside it.
  if (isSmall(sides))
    targets.push({ handle: 'move', at: between(corners[0], corners[2]) })
  let nearest: Handle | 'move' | null = null
  let distance = REACH[pointer]
  for (const { handle, at } of targets) {
    const away = gap(at, press)
    if (away < distance || (away === distance && !nearest)) {
      nearest = handle
      distance = away
    }
  }
  if (nearest) return nearest
  const { along, down, width, height } = sides
  const x = press.x - corners[0].x
  const y = press.y - corners[0].y
  const across = x * along.x + y * along.y
  const below = x * down.x + y * down.y
  return across >= 0 && across <= width && below >= 0 && below <= height
    ? 'move'
    : null
}

const KEYS = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
}

// One pixel along the side of the document that is closest to the arrow on the screen.
export function arrowStep(key: keyof typeof KEYS, [a, b, c, d]: Matrix): Point {
  const x = a * KEYS[key].x + c * KEYS[key].y
  const y = b * KEYS[key].x + d * KEYS[key].y
  // Halfway between both, rounding must not decide.
  return Math.abs(x) >= Math.abs(y) * (1 - 1e-9)
    ? { x: Math.sign(x), y: 0 }
    : { x: 0, y: Math.sign(y) }
}

const CURSORS = [
  'ew-resize',
  'nwse-resize',
  'ns-resize',
  'nesw-resize',
] as const

// The arrow that points the way the handle moves on the screen.
export function resizeCursor(
  handle: Handle,
  [a, b, c, d]: Matrix,
): (typeof CURSORS)[number] {
  const x = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0
  const y = handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0
  const angle = Math.atan2(b * x + d * y, a * x + c * y)
  return CURSORS[(Math.round(angle / (Math.PI / 4)) + 4) % 4]
}
