// Geometry in document pixels. Pixel (i, j) covers [i, i + 1) × [j, j + 1),
// so every rectangle used for painting or redrawing has integer edges.

export interface Point {
  x: number
  y: number
}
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
// The subset of DOMRect the conversion needs, so it can be tested without a DOM.
export interface BoxLike {
  left: number
  top: number
  width: number
  height: number
}

export function isEmptyRect(r: Rect): boolean {
  return !(r.width > 0 && r.height > 0)
}

// Bounds of everything a brush segment can touch. The padding covers the
// brush radius plus antialiasing and soft-edge gradients; pressure never
// makes the radius larger than half the diameter. Bounds come from the
// footprint, not the centre line, so a stroke just outside the canvas still
// paints the part of its footprint that overlaps it.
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
// nothing is left, which callers treat as "nothing to paint or redraw".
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

// Converts a pointer position to document pixels using the canvas's current
// on-screen box, which already includes CSS zoom and pan. Returns null while
// the box has no usable size (studio hidden, canvas detached), so the sample
// is ignored instead of painting at a wrong position.
export function clientToDocument(
  client: Point,
  box: BoxLike,
  size: Size,
): Point | null {
  const usable =
    box.width > 0 &&
    box.height > 0 &&
    Number.isFinite(box.width) &&
    Number.isFinite(box.height)
  if (!usable) return null
  return {
    x: ((client.x - box.left) * size.width) / box.width,
    y: ((client.y - box.top) * size.height) / box.height,
  }
}
