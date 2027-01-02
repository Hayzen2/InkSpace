// A change of the canvas is one rectangle: the new canvas in pixels of the present one.
import { clipRect, isEmptyRect, type Rect, type Size } from '../geometry'
import { rasterBytes } from '../raster/memory-budget'
import { MAX_DIMENSION } from './drawing-document'

export function overlap(a: Rect, b: Rect): Rect | null {
  const inside = clipRect(
    { ...a, x: a.x - b.x, y: a.y - b.y },
    b.width,
    b.height,
  )
  return inside && { ...inside, x: inside.x + b.x, y: inside.y + b.y }
}

const whole = ({ width, height }: Size): Rect => ({ x: 0, y: 0, width, height })

export function assertBounds(canvas: Size, bounds: Rect): void {
  const { x, y, width, height } = bounds
  const fits = (side: number) => side >= 1 && side <= MAX_DIMENSION
  if (
    ![x, y, width, height].every(Number.isInteger) ||
    !fits(width) ||
    !fits(height)
  )
    throw new Error('Canvas dimensions exceed the supported limit')
  if (!overlap(bounds, whole(canvas)))
    throw new Error('The new canvas must overlap the artwork')
}

export const isSameCanvas = (canvas: Size, bounds: Rect) =>
  bounds.x === 0 &&
  bounds.y === 0 &&
  bounds.width === canvas.width &&
  bounds.height === canvas.height

// The part of the present canvas that the new one shows too.
export function keptArea(canvas: Size, bounds: Rect): Rect {
  const kept = overlap(bounds, whole(canvas))
  if (!kept) throw new Error('The new canvas must overlap the artwork')
  return kept
}

// Everything else of the present canvas: above and below over its full width, left and
// right beside the kept part. They never overlap, so no pixel is kept twice.
export function cutStrips(canvas: Size, bounds: Rect): Rect[] {
  const { x, y, width, height } = keptArea(canvas, bounds)
  const right = x + width
  const bottom = y + height
  return [
    { x: 0, y: 0, width: canvas.width, height: y },
    {
      x: 0,
      y: bottom,
      width: canvas.width,
      height: canvas.height - bottom,
    },
    { x: 0, y, width: x, height },
    { x: right, y, width: canvas.width - right, height },
  ].filter((strip) => !isEmptyRect(strip))
}

// The change that leads back. Subtracting from 0 gives 0 and never -0.
export const reversed = (canvas: Size, bounds: Rect): Rect => ({
  x: 0 - bounds.x,
  y: 0 - bounds.y,
  width: canvas.width,
  height: canvas.height,
})

// Where the painted area of a layer lies on the new canvas. Null if nothing of it is left.
export function movedArea(
  painted: Rect | null,
  canvas: Size,
  bounds: Rect,
): Rect | null {
  const kept = painted && overlap(painted, keptArea(canvas, bounds))
  return kept && { ...kept, x: kept.x - bounds.x, y: kept.y - bounds.y }
}

// The memory for the pixels that the change cuts. Areas that were never painted are
// transparent and need not be kept.
export function cutBytes(
  layers: readonly { painted: Rect | null }[],
  canvas: Size,
  bounds: Rect,
): number {
  let bytes = 0
  for (const strip of cutStrips(canvas, bounds))
    for (const { painted } of layers) {
      const cut = painted && overlap(painted, strip)
      if (cut) bytes += rasterBytes(cut.width, cut.height)
    }
  return bytes
}
