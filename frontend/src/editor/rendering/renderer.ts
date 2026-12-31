import { clipRect, unionRect, type Rect, type Size } from '../geometry'
import type { DocumentState } from '../document/document-state'
import { rasterBytes } from '../raster/memory-budget'
import { freeCanvas, type RasterFactory } from '../raster/raster-factory'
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

export type DisplayContainer = Pick<HTMLElement, 'append'>

export interface RendererOptions {
  factory: RasterFactory
  scheduler?: FrameScheduler
  // Redraws everything on each frame, to measure what partial redraws save.
  fullFrames?: boolean
  // Records performance measures.
  instrument?: boolean
  createDisplay?: () => HTMLCanvasElement
}

type Display = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }

const whole = ({ width, height }: Size): Rect => ({ x: 0, y: 0, width, height })

// Draws the open document onto a canvas in the page. Changes mark an area as
// dirty, and at most one scheduled frame redraws it. This is safe because every
// blend mode depends only on the pixels at the same position. Nobody else
// may keep the canvas.
export class Renderer {
  private display: Display
  private doc: DocumentState | null = null
  private pending: Rect | null = null
  private frame = 0
  private disposed = false
  private readonly scheduler: FrameScheduler
  private readonly stats = { frames: 0, compositedPixels: 0 }
  private measures = 0

  constructor(
    container: DisplayContainer,
    private readonly options: RendererOptions,
  ) {
    this.scheduler = options.scheduler ?? browserFrames
    const canvas = options.createDisplay?.() ?? document.createElement('canvas')
    container.append(canvas)
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      canvas.remove()
      throw new Error('Canvas 2D not available')
    }
    this.display = { canvas, ctx }
  }

  // Shows a new document, or none. It is drawn before this returns, so no blank
  // frame appears.
  attach(doc: DocumentState | null) {
    if (this.disposed) throw new Error('The renderer was disposed')
    this.dropPending()
    this.doc = doc
    const { canvas } = this.display
    if (!doc) {
      // Nothing is shown.
      freeCanvas(canvas)
      this.options.factory.setDisplayBytes(0)
      return
    }
    const { width, height } = doc.meta
    // Setting the size clears a canvas, so it is only done when it changed.
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    this.options.factory.setDisplayBytes(rasterBytes(width, height))
    // The checkerboard behind a transparent canvas is drawn by CSS.
    canvas.classList.toggle('alpha-grid', doc.meta.background === 'transparent')
    this.draw(whole(doc.meta))
  }

  // Without a rectangle, the whole document is redrawn.
  invalidate(rect?: Rect) {
    const doc = this.doc
    if (this.disposed || !doc) return
    const { width, height } = doc.meta
    const clipped =
      !rect || this.options.fullFrames
        ? whole(doc.meta)
        : clipRect(rect, width, height)
    if (!clipped) return
    this.pending = unionRect(this.pending, clipped)
    if (!this.frame)
      this.frame = this.scheduler.request(() => {
        this.frame = 0
        this.drawPending()
      })
  }

  // Draws pending changes now.
  flush() {
    this.cancelFrame()
    this.drawPending()
  }

  // The color on the screen, with all changes up to now.
  pixel(x: number, y: number): Uint8ClampedArray {
    this.flush()
    return this.display.ctx.getImageData(x, y, 1, 1).data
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
      this.display.ctx,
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
  private dropPending() {
    this.cancelFrame()
    this.pending = null
  }

  counters() {
    return { ...this.stats }
  }

  markStats(detail: object) {
    if (this.options.instrument) performance.mark(STATS, { detail })
  }

  dispose() {
    if (this.disposed) return
    this.dropPending()
    this.doc = null
    this.disposed = true
    this.display.canvas.remove()
    freeCanvas(this.display.canvas)
    this.options.factory.setDisplayBytes(0)
  }
}
