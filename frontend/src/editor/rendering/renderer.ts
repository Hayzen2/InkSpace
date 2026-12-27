import { clipRect, unionRect, type Rect } from '../geometry'
import type { DocumentState } from '../document/document-state'
import { rasterBytes } from '../raster/memory-budget'
import type { RasterFactory } from '../raster/raster-factory'
import { compositeRegion } from './compositor'

export interface FrameScheduler {
  request(cb: () => void): number
  cancel(handle: number): void
}

const browserFrames: FrameScheduler = {
  request: (cb) => requestAnimationFrame(cb),
  cancel: (handle) => cancelAnimationFrame(handle),
}

const MEASURE = 'inkspace:composite'
const STATS = 'inkspace:stats'
const MEASURE_LIMIT = 2000

export interface RendererOptions {
  factory: RasterFactory
  scheduler?: FrameScheduler
  // Redraws everything on each frame, to measure what partial redraws save.
  fullFrames?: boolean
  // Records performance measures.
  instrument?: boolean
}

// Draws the open document onto the display canvas. Changes mark an area as
// dirty, and at most one scheduled frame redraws it. This is safe because every
// blend mode depends only on the pixels at the same position.
export class Renderer {
  private doc: DocumentState | null = null
  private pending: Rect | null = null
  private frame = 0
  private disposed = false
  private readonly scheduler: FrameScheduler
  private readonly stats = { frames: 0, compositedPixels: 0 }
  private measures = 0

  constructor(
    private readonly display: HTMLCanvasElement,
    private readonly ctx: CanvasRenderingContext2D,
    private readonly options: RendererOptions,
  ) {
    this.scheduler = options.scheduler ?? browserFrames
  }

  // Shows a new document, or none. It is drawn before this returns, so no blank
  // frame appears.
  attach(doc: DocumentState | null) {
    if (this.disposed) throw new Error('The renderer was disposed')
    this.cancelFrame()
    this.pending = null
    this.doc = doc
    if (!doc) {
      // Frees the pixels of the display, as nothing is shown.
      this.display.width = this.display.height = 0
      this.options.factory.setDisplayBytes(0)
      return
    }
    const { width, height, background } = doc.meta
    // Setting the size clears a canvas, so it is only done when it changed.
    if (this.display.width !== width || this.display.height !== height) {
      this.display.width = width
      this.display.height = height
    }
    this.options.factory.setDisplayBytes(rasterBytes(width, height))
    // The checkerboard behind a transparent canvas is drawn by CSS.
    this.display.classList.toggle('alpha-grid', background === 'transparent')
    this.draw({ x: 0, y: 0, width, height })
  }

  // Without a rectangle, the whole document is redrawn.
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

  // Draws pending changes now, for readers such as the color picker.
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

  counters() {
    return { ...this.stats }
  }

  markStats(detail: object) {
    if (this.options.instrument) performance.mark(STATS, { detail })
  }

  dispose() {
    this.cancelFrame()
    this.pending = null
    this.doc = null
    this.disposed = true
  }
}
