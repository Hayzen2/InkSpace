export interface Point {
  x: number
  y: number
}
// In document pixels. Rectangles for painting and redrawing have whole-number
// edges, because pixel i covers the range from i to i + 1.
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
export interface Size {
  width: number
  height: number
}

// The size of a small picture of a canvas: the same shape, at most `width` wide and
// twice as high.
export function previewSize(canvas: Size, width: number): Size {
  const scale = Math.min(width / canvas.width, (2 * width) / canvas.height)
  return {
    width: Math.max(1, Math.round(canvas.width * scale)),
    height: Math.max(1, Math.round(canvas.height * scale)),
  }
}

export function isEmptyRect(r: Rect): boolean {
  return !(r.width > 0 && r.height > 0)
}

// Bounds of everything a brush segment can touch: the brush radius plus two
// pixels for soft and smoothed edges.
export function footprintBounds(
  from: Point,
  to: Point,
  diameter: number,
): Rect {
  const pad = Math.max(2, Math.ceil(diameter / 2) + 2)
  const x = Math.floor(Math.min(from.x, to.x) - pad)
  const y = Math.floor(Math.min(from.y, to.y) - pad)
  const right = Math.ceil(Math.max(from.x, to.x) + pad)
  const bottom = Math.ceil(Math.max(from.y, to.y) + pad)
  return { x, y, width: right - x, height: bottom - y }
}

// Clips to the document and snaps outward to whole pixels. Returns null when
// nothing is left.
export function clipRect(r: Rect, width: number, height: number): Rect | null {
  const x = Math.max(0, Math.floor(r.x))
  const y = Math.max(0, Math.floor(r.y))
  const right = Math.min(width, Math.ceil(r.x + r.width))
  const bottom = Math.min(height, Math.ceil(r.y + r.height))
  // Written so NaN inputs also fail the test.
  if (!(right > x && bottom > y)) return null
  return { x, y, width: right - x, height: bottom - y }
}

export function unionRect(a: Rect | null, b: Rect): Rect {
  if (!a) return { ...b }
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  const right = Math.max(a.x + a.width, b.x + b.width)
  const bottom = Math.max(a.y + a.height, b.y + b.height)
  return { x, y, width: right - x, height: bottom - y }
}
