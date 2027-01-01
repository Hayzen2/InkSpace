import { cutStrips, movedArea } from '../document/canvas-bounds'
import type { DocumentState } from '../document/document-state'
import { unionRect, type Rect, type Size } from '../geometry'
import { copyPixels, cutPixels, type CutPixels } from '../raster/cut-pixels'
import { markLayerEncoded } from '../raster/layer-image'
import {
  RasterAllocationError,
  type RasterFactory,
  type RasterSurface,
} from '../raster/raster-factory'
import type { Renderer } from '../rendering/renderer'

type Areas = ReadonlyMap<string, Rect | null>

// Everything a change of the canvas needs, made while the document still shows and keeps
// its earlier state. Until it is used, releasing it undoes all of the work.
export interface PreparedBounds {
  size: Size
  layers: Map<string, { raster: RasterSurface; painted: Rect | null }>
  cut: CutPixels
  display: RasterSurface
  release(): void
}

// For undo and redo, `returning` holds what the opposite change cut, and the painted
// areas from before it.
export function prepareBounds(
  rasters: RasterFactory,
  renderer: Renderer,
  document: DocumentState,
  bounds: Rect,
  returning?: { cut: CutPixels; painted: Areas },
): PreparedBounds {
  const { background } = document.meta
  const size = { width: bounds.width, height: bounds.height }
  const made: { release(): void }[] = []
  const release = () => {
    for (const each of made) each.release()
  }
  try {
    const strips = cutStrips(document.meta, bounds)
    const cut = cutPixels(rasters, document.layers, strips)
    made.push(cut)
    const layers: PreparedBounds['layers'] = new Map()
    for (const { id, raster: source, painted: area } of document.layers) {
      const raster = rasters.create(size.width, size.height)
      made.push(raster)
      // The rest of the layer is transparent. Not copying it saves time, and the memory
      // that some browsers only use for canvases once they are written to.
      const moved = movedArea(area, document.meta, bounds)
      if (moved) {
        const { x, y } = moved
        const from = { ...moved, x: x + bounds.x, y: y + bounds.y }
        copyPixels(source, from, raster, { x, y })
      }
      returning?.cut.restore(id, raster)
      // Both areas together: the layer may have been painted since in a way that no
      // step describes.
      const earlier = returning?.painted.get(id) ?? null
      const painted = moved ? unionRect(earlier, moved) : earlier
      if (!painted) markLayerEncoded(raster, '')
      layers.set(id, { raster, painted })
    }
    const display = renderer.prepare(
      bounds,
      document.layers.map((layer) => ({ ...layer, ...layers.get(layer.id)! })),
      background,
    )
    made.push(display)
    // Some browsers can say that a canvas lost its pixels. A copy of it would be empty.
    const used = [...document.layers, ...layers.values()]
    if (used.some(({ raster }) => raster.ctx.isContextLost?.()))
      throw new RasterAllocationError()
    return { size, layers, cut, display, release }
  } catch (error) {
    release()
    throw error
  }
}

// Exchanges the canvas on the screen, the layers and the step. Nothing here needs memory,
// and if one of the exchanges fails, the earlier ones are taken back. `record` stores the
// step. It comes last, so a step never has to be taken back.
export function commitBounds(
  renderer: Renderer,
  document: DocumentState,
  { size, layers, display, release }: PreparedBounds,
  record: () => void,
) {
  const wayBack: (() => void)[] = []
  const goBack = () => {
    while (wayBack.length) wayBack.pop()!()
  }
  let finish: () => void
  let old: RasterSurface[]
  try {
    const screen = renderer.swap(display)
    wayBack.push(screen.goBack)
    const replaced = document.replaceCanvas(size, layers)
    wayBack.push(replaced.goBack)
    record()
    finish = screen.finish
    old = replaced.old
  } catch (error) {
    goBack()
    release()
    throw error
  }
  finish()
  for (const raster of old) raster.release()
}
