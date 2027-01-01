import { clipRect, unionRect, type Rect, type Size } from '../geometry'
import { keptArea } from '../document/canvas-bounds'
import type {
  Background,
  DocumentState,
  Layer,
} from '../document/document-state'
import { copyPixels } from '../raster/cut-pixels'
import { rasterBytes } from '../raster/memory-budget'
import {
  freeCanvas,
  type RasterFactory,
  type RasterSurface,
} from '../raster/raster-factory'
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

// A prepared display that is already on the screen, while the earlier one still exists.
export interface Exchange {
  // Shows the earlier display again. It needs no memory, so it cannot fail for lack of it.
  goBack(): void
  // Frees the earlier display.
  finish(): void
}

const whole = ({ width, height }: Size): Rect => ({ x: 0, y: 0, width, height })

// Draws the open document onto a canvas in the page. Changes mark an area as
// dirty, and at most one scheduled frame redraws it. This is safe because every
// blend mode depends only on the pixels at the same position. The canvas can be
// exchanged, so nobody else may keep it.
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
    this.showBackground()
    this.draw(whole(doc.meta))
  }

  // The checkerboard behind a transparent canvas is drawn by CSS.
  private showBackground(
    { canvas }: Pick<Display, 'canvas'> = this.display,
    background = this.doc!.meta.background,
  ) {
    canvas.classList.toggle('alpha-grid', background === 'transparent')
  }

  backgroundChanged() {
    if (this.disposed || !this.doc) return
    this.showBackground()
    this.invalidate()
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
    const { layers, meta } = this.doc!
    this.composite(this.display.ctx, layers, meta.background, rect)
  }

  private composite(
    ctx: CanvasRenderingContext2D,
    layers: readonly Layer[],
    background: Background,
    rect: Rect,
  ) {
    const start = this.options.instrument ? performance.now() : 0
    const drawn = compositeRegion(ctx, layers, background, rect)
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

  // A second display with the complete picture for these bounds of the present canvas,
  // not on the screen yet. The caller releases it, unless an exchange with it was
  // finished.
  prepare(
    bounds: Rect,
    layers: readonly Layer[],
    background: Background,
  ): RasterSurface {
    const { width, height } = bounds
    const prepared = this.options.factory.create(width, height, 'display')
    try {
      this.showBackground(prepared, background)
      if (this.isOnScreen(bounds))
        copyPixels(this.display, bounds, prepared, { x: 0, y: 0 })
      else this.composite(prepared.ctx, layers, background, whole(bounds))
      return prepared
    } catch (error) {
      prepared.release()
      throw error
    }
  }

  // Whether the screen shows the whole picture for these bounds, with all changes up to
  // now. Copying it is faster than drawing all layers again.
  private isOnScreen(bounds: Rect) {
    const { canvas, ctx } = this.display
    const { width, height } = keptArea(canvas, bounds)
    return (
      width === bounds.width &&
      height === bounds.height &&
      !this.pending &&
      !ctx.isContextLost?.()
    )
  }

  swap(prepared: RasterSurface): Exchange {
    const earlier = this.display
    const next = { canvas: prepared.canvas, ctx: prepared.ctx }
    earlier.canvas.replaceWith(next.canvas)
    this.display = next
    return {
      goBack: () => {
        next.canvas.replaceWith(earlier.canvas)
        this.display = earlier
      },
      finish: () => {
        // The new display was drawn from the present layers, so nothing is missing.
        this.dropPending()
        prepared.handOver()
        this.options.factory.setDisplayBytes(prepared.bytes)
        freeCanvas(earlier.canvas)
      },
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
