import type { Layer } from '../document/document-state'
import { overlap } from '../document/canvas-bounds'
import type { Point, Rect } from '../geometry'
import type { RasterFactory, RasterSurface } from './raster-factory'

// Copies pixels exactly: whole-number positions, no scaling and nothing to blend with.
// The target must be empty there.
export function copyPixels(
  source: Pick<RasterSurface, 'canvas'>,
  area: Rect,
  target: RasterSurface,
  at: Point,
) {
  const { ctx } = target
  const { x, y, width, height } = area
  ctx.save()
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(source.canvas, x, y, width, height, at.x, at.y, width, height)
  } finally {
    ctx.restore()
  }
}

// What a change of the canvas cut off, so undo can put it back. It is kept as canvases,
// because every other form is converted on the way or cannot be released at once.
export interface CutPixels {
  readonly bytes: number
  readonly count: number
  // Onto the empty edges of a raster that has the size from before the cut.
  restore(layerId: string, target: RasterSurface): void
  release(): void
}

export function cutPixels(
  rasters: RasterFactory,
  layers: readonly Pick<Layer, 'id' | 'raster' | 'painted'>[],
  strips: readonly Rect[],
): CutPixels {
  const kept: { layerId: string; area: Rect; raster: RasterSurface }[] = []
  const release = () => {
    for (const { raster } of kept) raster.release()
    kept.length = 0
  }
  try {
    for (const { id, raster: source, painted } of layers)
      for (const strip of strips) {
        // Outside the painted area there is nothing to lose.
        const area = painted && overlap(painted, strip)
        if (!area) continue
        const raster = rasters.create(area.width, area.height, 'cut')
        kept.push({ layerId: id, area, raster })
        copyPixels(source, area, raster, { x: 0, y: 0 })
      }
  } catch (error) {
    release()
    throw error
  }
  return {
    get bytes() {
      return kept.reduce((sum, { raster }) => sum + raster.bytes, 0)
    },
    get count() {
      return kept.length
    },
    restore(layerId, target) {
      for (const { layerId: id, area, raster } of kept)
        if (id === layerId)
          copyPixels(raster, { ...area, x: 0, y: 0 }, target, area)
    },
    release,
  }
}
