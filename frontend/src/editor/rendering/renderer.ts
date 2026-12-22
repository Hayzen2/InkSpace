// Draws the open document onto the display canvas. Changes mark a
// rectangle as dirty; at most one animation frame is scheduled, and it
// redraws only the dirty rectangle. Every supported blend mode is a
// per-pixel function of the layer pixels at the same position, so redrawing
// part of the picture gives exactly the pixels a full redraw would give
// there. Tests prove this rather than assume it.
import { clipRect, unionRect, type Rect } from '../geometry'
import type { DocumentState, Layer } from '../document/document-state'
import type { RasterFactory } from '../raster/raster-factory'

export interface FrameScheduler {
  request(cb: () => void): number
  cancel(handle: number): void
}

const browserFrames: FrameScheduler = {
  request: (cb) => requestAnimationFrame(cb),
  cancel: (handle) => cancelAnimationFrame(handle),
}

export type Scale = { x: number; y: number }

// Composites `layers` over `background` inside `rect` (document pixels).
// With a scale, the result lands in the scaled rectangle of the target,
// which previews use. Sets every context state it relies on inside
// save/restore, so the caller's context state is unchanged afterwards.
// Returns the number of layers drawn.
export function compositeRegion(
  ctx: CanvasRenderingContext2D,
  layers: readonly Layer[],
  background: string,
  rect: Rect,
  scale: Scale = { x: 1, y: 1 },
): number {
  const scaled = scale.x !== 1 || scale.y !== 1
  const dx = Math.round(rect.x * scale.x)
  const dy = Math.round(rect.y * scale.y)
  const dw = Math.round((rect.x + rect.width) * scale.x) - dx
  const dh = Math.round((rect.y + rect.height) * scale.y) - dy
  let drawn = 0
  ctx.save()
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    // One-to-one copies must not be resampled.
    ctx.imageSmoothingEnabled = scaled
    ctx.clearRect(dx, dy, dw, dh)
    if (background !== 'transparent') {
      ctx.fillStyle = background
      ctx.fillRect(dx, dy, dw, dh)
    }
    for (const layer of layers) {
      if (!layer.visible || layer.opacity <= 0) continue
      ctx.globalAlpha = layer.opacity
      ctx.globalCompositeOperation = layer.blend
      ctx.drawImage(
        layer.raster.canvas,
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        dx,
        dy,
        dw,
        dh,
      )
      drawn++
    }
  } finally {
    ctx.restore()
  }
  return drawn
}

const MEASURE = 'inkspace:composite'
const STATS = 'inkspace:stats'
const MEASURE_LIMIT = 2000
// Previews are requested at two widths today (layer thumbnails and the
// navigator); keeping two per layer bounds the cache.
const WIDTHS_PER_KEY = 2

export interface RendererOptions {
  factory: RasterFactory
  scheduler?: FrameScheduler
  // Redraw the whole document on every frame; used only to measure what
  // incremental rendering saves.
  fullFrames?: boolean
  // Record performance measures; off unless the performance flag is set.
  instrument?: boolean
}

export class Renderer {
  private doc: DocumentState | null = null
  private pending: Rect | null = null
  private frame = 0
  private disposed = false
  private readonly scheduler: FrameScheduler
  private readonly cache = new Map<string, { version: number; url: string }>()
  private readonly stats = { frames: 0, compositedPixels: 0, encodes: 0 }
  private measures = 0

  constructor(
    private readonly display: HTMLCanvasElement,
    private readonly ctx: CanvasRenderingContext2D,
    private readonly options: RendererOptions,
  ) {
    this.scheduler = options.scheduler ?? browserFrames
  }

  // Shows a new document (or none). Drops the previous document's pending
  // rectangle and frame, resizes the display only if the size changed, and
  // draws everything before returning, so no blank frame appears.
  attach(doc: DocumentState | null) {
    if (this.disposed) throw new Error('The renderer was disposed')
    this.cancelFrame()
    this.pending = null
    this.cache.clear()
    this.doc = doc
    if (!doc) {
      this.ctx.clearRect(0, 0, this.display.width, this.display.height)
      return
    }
    const { width, height, background } = doc.meta
    if (this.display.width !== width || this.display.height !== height) {
      this.display.width = width
      this.display.height = height
    }
    this.options.factory.setDisplayBytes(width * height * 4)
    // The checkerboard behind a transparent canvas is drawn by CSS.
    this.display.classList.toggle('alpha-grid', background === 'transparent')
    this.draw({ x: 0, y: 0, width, height })
  }

  // Marks a rectangle (or the whole document) as needing a redraw.
  invalidate(rect?: Rect) {
    const doc = this.doc
    if (this.disposed || !doc) return
    const { width, height } = doc.meta
    const whole = { x: 0, y: 0, width, height }
    const clipped =
      !rect || this.options.fullFrames ? whole : clipRect(rect, width, height)
    if (!clipped) return
    this.pending = unionRect(this.pending, clipped)
    if (!this.frame)
      this.frame = this.scheduler.request(() => {
        this.frame = 0
        this.drawPending()
      })
  }

  // Draws pending work now, for readers such as the colour picker.
  flush() {
    this.cancelFrame()
    this.drawPending()
  }

  private drawPending() {
    const rect = this.pending
    this.pending = null
    if (rect && this.doc) this.draw(rect)
  }

  private draw(rect: Rect) {
    const doc = this.doc!
    const start = this.options.instrument ? performance.now() : 0
    const drawn = compositeRegion(
      this.ctx,
      doc.layers,
      doc.meta.background,
      rect,
    )
    this.stats.frames++
    this.stats.compositedPixels += rect.width * rect.height * drawn
    if (this.options.instrument) {
      performance.measure(MEASURE, { start, end: performance.now() })
      if (++this.measures >= MEASURE_LIMIT) {
        performance.clearMeasures(MEASURE)
        this.measures = 0
      }
    }
  }

  private cancelFrame() {
    if (this.frame) this.scheduler.cancel(this.frame)
    this.frame = 0
  }

  // A data URL of one layer (or, without a layer id, of the document) at
  // the given width. Cached until the layer's or document's version changes;
  // with `keepCached`, an outdated cached image is returned as it is.
  preview(
    layerId: string | undefined,
    width: number,
    keepCached = false,
  ): string {
    const doc = this.doc
    if (!doc) throw new Error('No document is open')
    const layer = layerId ? doc.layers.find((l) => l.id === layerId) : undefined
    if (layerId && !layer) throw new Error('Unknown layer')
    this.prune(doc)
    const key = `${layerId ?? ''}|${width}`
    const version = layer ? layer.version : doc.visualVersion
    const hit = this.cache.get(key)
    if (hit && (hit.version === version || keepCached)) return hit.url
    const { width: dw, height: dh, background } = doc.meta
    const height = Math.max(1, Math.round(width * Math.min(2, dh / dw)))
    const target = this.options.factory.create(width, height, 'temp')
    try {
      const scale = { x: width / dw, y: height / dh }
      const whole = { x: 0, y: 0, width: dw, height: dh }
      if (layer)
        compositeRegion(target.ctx, [layer], 'transparent', whole, scale)
      else compositeRegion(target.ctx, doc.layers, background, whole, scale)
      const png = !!layer || background === 'transparent'
      const url = png
        ? target.canvas.toDataURL('image/png')
        : target.canvas.toDataURL('image/jpeg', 0.82)
      this.stats.encodes++
      this.cache.delete(key)
      this.cache.set(key, { version, url })
      this.limitWidths(layerId ?? '')
      return url
    } finally {
      target.release()
    }
  }

  private prune(doc: DocumentState) {
    const ids = new Set(doc.layers.map((l) => l.id))
    for (const key of this.cache.keys()) {
      const id = key.slice(0, key.lastIndexOf('|'))
      if (id && !ids.has(id)) this.cache.delete(key)
    }
  }

  private limitWidths(id: string) {
    const keys = [...this.cache.keys()].filter(
      (k) => k.slice(0, k.lastIndexOf('|')) === id,
    )
    // Map keeps insertion order, so the first keys are the least recent.
    for (const k of keys.slice(0, Math.max(0, keys.length - WIDTHS_PER_KEY)))
      this.cache.delete(k)
  }

  evict(layerId: string) {
    for (const key of [...this.cache.keys()])
      if (key.slice(0, key.lastIndexOf('|')) === layerId) this.cache.delete(key)
  }

  cacheSize() {
    return this.cache.size
  }

  counters() {
    return { ...this.stats }
  }

  // Publishes engine statistics as a performance mark when instrumentation
  // is on; does nothing otherwise.
  markStats(detail: object) {
    if (this.options.instrument) performance.mark(STATS, { detail })
  }

  dispose() {
    this.cancelFrame()
    this.pending = null
    this.cache.clear()
    this.doc = null
    this.disposed = true
  }
}
