import {
  DocumentState,
  type DocumentChange,
  type DocumentMeta,
} from '../document/document-state'
import {
  clipRect,
  clientToDocument,
  footprintBounds,
  unionRect,
  type Point,
  type Rect,
} from '../geometry'
import {
  MAX_LAYERS,
  normalizeLayer,
  validateDocument,
  type DrawingDocument,
  type LayerInfo,
  type LayerProps,
} from '../document/drawing-document'
import {
  samplePressure,
  suitsRustBrush,
  type BrushSample,
  type BrushSettings,
} from '../brush/brush-settings'
import { paintCanvasSegment } from '../brush/canvas-brush'
import { BrushComputeError, type RasterBrush } from '../brush/wasm-brush'
import {
  UNDECODABLE_LAYER,
  decodeImage,
  drawLayerImage,
  encodeLayer,
  markLayerChanged,
  markLayerEncoded,
  type DecodedImage,
  type ImageDecoder,
} from '../raster/layer-image'
import {
  RASTER_BUDGET_CEILING,
  RasterBudgetError,
  budgetFor,
  steadyBytes,
  type CapacityEstimate,
  type CapacityRequest,
  type DocSize,
} from '../raster/memory-budget'
import { withDensity } from '../raster/png-density'
import {
  createCanvasRasterFactory,
  type RasterFactory,
  type RasterSurface,
} from '../raster/raster-factory'
import { compositeRegion } from '../rendering/compositor'
import { Renderer, type FrameScheduler } from '../rendering/renderer'
import { toDrawingDocument, toMeta, toNewLayer } from './document-conversion'
import { StrokeHistory } from './stroke-history'

export type EngineState =
  'empty' | 'idle' | 'opening' | 'drawing' | 'restoring' | 'disposed'
export type OpenResult = 'opened' | 'superseded' | 'disposed'
export type SessionChange =
  'active-layer' | 'state' | 'history' | 'brush-mode' | 'integrity' | 'session'
export type Integrity = 'ok' | 'suspect'

export const BUSY_MESSAGE = 'Wait for the current edit to finish'
export const NO_DOCUMENT_MESSAGE = 'No document is open'
const DISPOSED_MESSAGE = 'The drawing engine was closed'
export const STROKE_UNDONE_MESSAGE =
  'The brush failed and the stroke was undone.'
export const STROKE_NOT_UNDONE_MESSAGE =
  'The brush failed and the stroke could not be undone. Autosave is paused so your saved copy stays as it was. Export a PNG or download the project to keep what is on screen.'

type Stroke = {
  layerId: string
  before: string
  settings: BrushSettings
  last: BrushSample
  // Everything painted so far; null while the stroke painted nothing.
  region: Rect | null
}

export interface EngineOptions {
  rasters?: RasterFactory
  scheduler?: FrameScheduler
  decode?: ImageDecoder
  // '1' records performance entries; 'full' also redraws everything each frame,
  // for comparison. Defaults to the `inkspace:perf` local storage flag.
  instrument?: 'off' | '1' | 'full'
  context?: CanvasRenderingContext2D
  // On by default in development.
  checkInvariants?: boolean
}

export interface EngineStats {
  live: number
  liveBytes: number
  steadyBytes: number
  peakBytes: number
  budget: number
  historyBytes: number
  layers: number
  frames: number
  compositedPixels: number
  encodes: number
}

type Operation =
  'structural' | 'property' | 'active' | 'serialize' | 'begin' | 'undo'

const BUSY_STATES: readonly EngineState[] = ['opening', 'drawing', 'restoring']

const sizeOf = (doc: { width: number; height: number; layers: unknown[] }) => ({
  width: doc.width,
  height: doc.height,
  layers: doc.layers.length,
})

function releaseLayers(doc: DocumentState) {
  for (const layer of doc.layers) layer.raster.release()
}

function encodePNG(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('Could not encode PNG'))),
      'image/png',
    ),
  )
}

function readInstrumentFlag(): 'off' | '1' | 'full' {
  try {
    const flag = globalThis.localStorage?.getItem('inkspace:perf')
    return flag === '1' || flag === 'full' ? flag : 'off'
  } catch {
    return 'off'
  }
}

function createDefaultFactory() {
  const memory = (globalThis.navigator as { deviceMemory?: number } | undefined)
    ?.deviceMemory
  return createCanvasRasterFactory(budgetFor(RASTER_BUDGET_CEILING, memory))
}

// The only drawing object the Vue app talks to. Each asynchronous operation takes
// a new generation number and stops, changing nothing, once a newer one started.
export class DrawingEngine {
  private readonly viewer: HTMLCanvasElement
  private readonly display: CanvasRenderingContext2D
  private readonly rasters: RasterFactory
  private readonly renderer: Renderer
  private readonly decode: ImageDecoder
  private readonly checksInvariants: boolean
  private doc: DocumentState | null = null
  private _state: EngineState = 'empty'
  private generation = 0
  private inflight: RasterSurface[] | null = null
  private activeStroke: Stroke | null = null
  private readonly history = new StrokeHistory()
  private rasterBrush: RasterBrush | null = null
  private _session = 0
  private _integrity: Integrity = 'ok'
  private lastPeak = 0
  private idleWaiters: (() => void)[] = []
  private memoryReport = { queued: false, bytes: 0 }

  onDocumentChange: ((change: DocumentChange) => void) | null = null
  onSessionChange: ((change: SessionChange) => void) | null = null
  // Messages for the user.
  onNotice: ((message: string) => void) | null = null
  // Kept apart from session changes, which redraw panels: their previews change
  // memory again, so the notifications would never end.
  onMemoryChange: (() => void) | null = null

  constructor(viewer: HTMLCanvasElement, options: EngineOptions = {}) {
    this.viewer = viewer
    const ctx = options.context ?? viewer.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D not available')
    this.display = ctx
    this.rasters = options.rasters ?? createDefaultFactory()
    this.rasters.onChange = () => this.reportMemory()
    this.decode = options.decode ?? decodeImage
    this.checksInvariants = options.checkInvariants ?? !!import.meta.env?.DEV
    const flag = options.instrument ?? readInstrumentFlag()
    this.renderer = new Renderer(viewer, ctx, {
      factory: this.rasters,
      scheduler: options.scheduler,
      fullFrames: flag === 'full',
      instrument: flag !== 'off',
    })
  }

  state(): EngineState {
    return this._state
  }
  get disposed() {
    return this._state === 'disposed'
  }
  // Increases on every open, so saves can tell a reopened project from its
  // earlier session.
  session() {
    return this._session
  }
  integrity(): Integrity {
    return this._integrity
  }

  // Resolves when no open, stroke or restore is running.
  whenIdle(): Promise<void> {
    if (!BUSY_STATES.includes(this._state)) return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  private setState(next: EngineState) {
    if (this._state === next) return
    this._state = next
    this.emitSession('state')
    if (BUSY_STATES.includes(next)) return
    const waiters = this.idleWaiters
    this.idleWaiters = []
    for (const resolve of waiters) resolve()
  }

  private emitDocument(change: DocumentChange) {
    this.assertConsistent()
    this.onDocumentChange?.(change)
  }
  private emitSession(change: SessionChange) {
    this.onSessionChange?.(change)
  }

  // Waits for the current step to end, so a short-lived raster such as a preview
  // is not reported.
  private reportMemory() {
    if (this.memoryReport.queued) return
    this.memoryReport.queued = true
    queueMicrotask(() => {
      this.memoryReport.queued = false
      const bytes = this.rasters.liveBytes + this.rasters.displayBytes
      if (bytes === this.memoryReport.bytes) return
      this.memoryReport.bytes = bytes
      this.onMemoryChange?.()
    })
  }

  private assertConsistent() {
    if (!this.checksInvariants || !this.doc) return
    this.doc.checkInvariants(this.rasters)
    const expected = this.doc.layers.length + (this.inflight?.length ?? 0)
    if (this._state === 'idle' && this.rasters.live !== expected)
      throw new Error(
        `Raster leak: ${this.rasters.live} live, ${expected} expected`,
      )
  }

  // Whether an operation may run now. Returns false when it should quietly do
  // nothing and throws when the caller must be told.
  private allow(operation: Operation): boolean {
    const state = this._state
    if (state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    if (state === 'empty') {
      if (['active', 'begin', 'undo'].includes(operation)) return false
      throw new Error(NO_DOCUMENT_MESSAGE)
    }
    if (operation === 'undo' || operation === 'begin') return state === 'idle'
    if (state === 'idle') return true
    if (state === 'opening') {
      if (operation !== 'serialize') throw new Error(BUSY_MESSAGE)
      if (!this.doc) throw new Error(NO_DOCUMENT_MESSAGE)
      return true
    }
    // While drawing or restoring.
    if (operation === 'structural' || operation === 'serialize')
      throw new Error(BUSY_MESSAGE)
    return true
  }

  private get document(): DocumentState {
    if (!this.doc) throw new Error(NO_DOCUMENT_MESSAGE)
    return this.doc
  }

  private documentSize(): DocSize {
    const { meta, layers } = this.document
    return { width: meta.width, height: meta.height, layers: layers.length }
  }

  private wholeCanvas(): Rect {
    return { x: 0, y: 0, width: this.width, height: this.height }
  }

  private isStale(generation: number) {
    return generation !== this.generation || this._state === 'disposed'
  }
  private staleResult(): OpenResult {
    return this._state === 'disposed' ? 'disposed' : 'superseded'
  }

  private releaseInflight() {
    if (!this.inflight) return
    for (const raster of this.inflight) raster.release()
    this.inflight = null
  }

  estimateOpen(data: DrawingDocument): CapacityEstimate {
    validateDocument(data)
    return this.rasters.estimate({ kind: 'open', next: sizeOf(data) })
  }

  // For a new canvas with one layer, next to the open project.
  estimateNew(size: { width: number; height: number }): CapacityEstimate {
    return this.rasters.estimate({
      kind: 'new',
      next: { width: size.width, height: size.height, layers: 1 },
    })
  }

  // Throws when the operation would exceed the memory budget.
  checkCapacity(request: CapacityRequest): CapacityEstimate {
    return this.rasters.check(request)
  }

  // Called when a newer request starts, so an older open cannot complete later.
  cancelPendingOpen() {
    if (this._state !== 'opening') return
    this.generation++
    this.releaseInflight()
    this.setState(this.doc ? 'idle' : 'empty')
  }

  async open(
    data: DrawingDocument,
    options: {
      growth?: boolean
      allowOverBudget?: boolean
      // The new document has replaced the old one, so the open can no longer be
      // cancelled. Must not throw.
      onCommitted?: () => void
    } = {},
  ): Promise<OpenResult> {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    if (this._state === 'drawing') this.end()
    const generation = ++this.generation
    // Free the rasters of an open that is still decoding before allocating more.
    this.releaseInflight()
    this.setState('opening')
    try {
      validateDocument(data)
      const layers = data.layers.map(normalizeLayer)
      const next = sizeOf(data)
      const estimate = this.rasters.estimate(
        options.growth ? { kind: 'new', next } : { kind: 'open', next },
      )
      if (estimate.over && (options.growth || !options.allowOverBudget))
        throw new RasterBudgetError(estimate)
      this.lastPeak = estimate.peak
      const inflight: RasterSurface[] = []
      this.inflight = inflight
      for (const layer of layers) {
        const raster = this.rasters.create(data.width, data.height)
        inflight.push(raster)
        const image = layer.png ? await this.decode(layer.png) : null
        if (this.isStale(generation)) return this.staleResult()
        // Only a resized copy may hold layers of another size than its canvas.
        if (
          image &&
          !options.growth &&
          (image.width !== data.width || image.height !== data.height)
        )
          throw new Error(UNDECODABLE_LAYER)
        drawLayerImage(raster, image, layer.png)
      }
      const doc = DocumentState.fromLayers(
        toMeta(data),
        layers.map((layer, i) => toNewLayer(layer, inflight[i])),
      )
      this.inflight = null
      const previous = this.doc
      this.show(doc, previous)
      this.doc = doc
      options.onCommitted?.()
      this.activeStroke = null
      this.history.clear()
      if (previous) releaseLayers(previous)
      this._session++
      this._integrity = 'ok'
      this.setState('idle')
      this.assertConsistent()
      this.emitSession('session')
      this.emitSession('active-layer')
      this.emitSession('history')
      this.emitSession('integrity')
      this.renderer.markStats(this.stats())
      return 'opened'
    } catch (error) {
      if (this.isStale(generation)) return this.staleResult()
      this.releaseInflight()
      this.setState(this.doc ? 'idle' : 'empty')
      throw error
    }
  }

  // On failure, the previous document returns to the screen and the new one is
  // released.
  private show(doc: DocumentState, previous: DocumentState | null) {
    try {
      this.renderer.attach(doc)
    } catch (error) {
      try {
        this.renderer.attach(previous)
      } catch {
        // Only the display is outdated; the engine still has the previous one.
      }
      releaseLayers(doc)
      throw error
    }
  }

  get width() {
    return this.doc?.meta.width ?? 1280
  }
  get height() {
    return this.doc?.meta.height ?? 800
  }
  meta(): DocumentMeta | undefined {
    return this.doc?.meta
  }
  list(): LayerInfo[] {
    return this.doc?.info() ?? []
  }
  activeLayerId() {
    return this.doc?.activeLayer.id ?? ''
  }
  canUndo() {
    return this._state === 'idle' && this.history.canUndo
  }
  canRedo() {
    return this._state === 'idle' && this.history.canRedo
  }
  strokes() {
    return this.history.entries.map(
      ({ layerId }) => this.doc?.layers.find((l) => l.id === layerId)?.name,
    )
  }

  preview(id?: string, width = 360): string | undefined {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    if (!this.doc) return undefined
    // Panels keep the last image during a stroke or undo, because encoding
    // would only repeat at the end.
    const busy = this._state === 'drawing' || this._state === 'restoring'
    return this.renderer.preview(id, width, busy)
  }

  pick(event: PointerEvent): string | undefined {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    if (!this.doc) return undefined
    this.renderer.flush()
    const point = this.toDocument(event) ?? { x: 0, y: 0 }
    const x = Math.min(this.width - 1, Math.max(0, Math.floor(point.x)))
    const y = Math.min(this.height - 1, Math.max(0, Math.floor(point.y)))
    const rgb = this.display.getImageData(x, y, 1, 1).data.slice(0, 3)
    return (
      '#' + Array.from(rgb, (v) => v.toString(16).padStart(2, '0')).join('')
    )
  }

  stats(): EngineStats {
    return {
      live: this.rasters.live,
      liveBytes: this.rasters.liveBytes,
      steadyBytes: this.doc ? steadyBytes(this.documentSize()) : 0,
      peakBytes: this.lastPeak,
      budget: this.rasters.budget,
      historyBytes: this.history.bytes,
      layers: this.doc?.layers.length ?? 0,
      ...this.renderer.counters(),
    }
  }

  updateMeta(patch: { title?: string; cloudId?: string | null }) {
    this.allow('property')
    const change = this.document.updateMeta(patch)
    if (change) this.emitDocument(change)
    return !!change
  }

  // Pixels, undo steps, the session and a warning about damage stay as they are.
  becomeCopy(id: string, title: string) {
    this.allow('property')
    this.emitDocument(this.document.becomeCopy(id, title))
  }

  private updateLayer(id: string, patch: Partial<LayerProps>) {
    this.allow('property')
    const change = this.document.updateLayer(id, patch)
    if (!change) return
    if (
      change.kind === 'layer' &&
      change.keys.some((k) => k !== 'name' && k !== 'locked')
    )
      this.renderer.invalidate()
    this.emitDocument(change)
  }

  setVisibility(id: string, visible: boolean) {
    this.updateLayer(id, { visible })
  }
  setOpacity(id: string, opacity: number) {
    this.updateLayer(id, { opacity })
  }
  rename(id: string, name: string) {
    this.updateLayer(id, { name })
  }
  edit(options: Partial<Pick<LayerProps, 'locked' | 'blend'>>) {
    const patch: Partial<LayerProps> = {}
    if (options.locked !== undefined) patch.locked = options.locked
    if (options.blend !== undefined) patch.blend = options.blend
    this.updateLayer(this.activeLayerId(), patch)
  }

  setActive(id: string): boolean {
    if (!this.allow('active')) return false
    const before = this.document.activeLayer.id
    if (!this.document.setActive(id)) return false
    if (before !== id) this.emitSession('active-layer')
    return true
  }

  private assertCanAddRaster() {
    this.rasters.check({ kind: 'grow', current: this.documentSize() })
  }

  private assertLayerSlotFree() {
    if (this.document.layers.length >= MAX_LAYERS)
      throw new Error('Maximum 40 layers')
  }

  // Used when a layer goes away, because stored strokes refer to it.
  private clearHistory() {
    const had = this.history.canUndo || this.history.canRedo
    this.history.clear()
    if (had) this.emitSession('history')
  }

  private insertAboveActive(props: LayerProps, raster: RasterSurface) {
    const doc = this.document
    const index = doc.layers.findIndex((l) => l.id === doc.activeLayer.id) + 1
    const id = crypto.randomUUID()
    const change = doc.insertLayer({ id, props, raster }, index)
    doc.setActive(id)
    this.renderer.invalidate()
    this.emitDocument(change)
    this.emitSession('active-layer')
  }

  addLayer() {
    this.allow('structural')
    this.assertLayerSlotFree()
    this.assertCanAddRaster()
    const { meta, layers } = this.document
    const raster = this.rasters.create(meta.width, meta.height)
    markLayerEncoded(raster, '')
    this.insertAboveActive(
      {
        name: `Layer ${layers.length + 1}`,
        visible: true,
        opacity: 1,
        locked: false,
        blend: 'source-over',
      },
      raster,
    )
  }

  duplicate() {
    this.allow('structural')
    this.assertLayerSlotFree()
    this.assertCanAddRaster()
    const { meta, activeLayer: source } = this.document
    const raster = this.rasters.create(meta.width, meta.height)
    raster.ctx.drawImage(source.raster.canvas, 0, 0)
    markLayerEncoded(raster, encodeLayer(source.raster))
    this.insertAboveActive(
      {
        name: source.name + ' copy',
        visible: true,
        opacity: source.opacity,
        locked: false,
        blend: source.blend,
      },
      raster,
    )
  }

  removeLayer(id: string) {
    this.allow('structural')
    const { change, removed } = this.document.removeLayer(id)
    removed.raster.release()
    this.renderer.evict(id)
    this.renderer.invalidate()
    this.clearHistory()
    this.emitDocument(change)
    this.emitSession('active-layer')
  }

  reorder(index: number) {
    this.allow('structural')
    const change = this.document.moveLayer(this.document.activeLayer.id, index)
    if (!change) return
    this.renderer.invalidate()
    this.emitDocument(change)
  }

  // Merges the active layer into the one below. The result is drawn into a new
  // raster first, so a failure leaves the document as it was.
  merge() {
    this.allow('structural')
    const doc = this.document
    const i = doc.layers.findIndex((l) => l.id === doc.activeLayer.id)
    const top = doc.layers[i]
    const lower = doc.layers[i - 1]
    if (
      !lower ||
      lower.locked ||
      top.locked ||
      !top.visible ||
      !lower.visible ||
      [lower, top].some((l) => l.blend !== 'source-over')
    )
      throw new Error('Merge requires two visible, unlocked Normal layers')
    this.assertCanAddRaster()
    const { width, height } = doc.meta
    const result = this.rasters.create(width, height, 'temp')
    try {
      compositeRegion(
        result.ctx,
        [lower, top],
        'transparent',
        this.wholeCanvas(),
      )
    } catch (error) {
      result.release()
      throw error
    }
    const { old } = doc.replaceRaster(lower.id, result)
    doc.updateLayer(lower.id, { opacity: 1 })
    const { change, removed } = doc.removeLayer(top.id)
    doc.setActive(lower.id)
    old.release()
    removed.raster.release()
    this.renderer.evict(top.id)
    this.renderer.invalidate()
    this.clearHistory()
    this.emitDocument(change)
    this.emitSession('active-layer')
  }

  setRasterBrush(brush: RasterBrush | null) {
    if (this.rasterBrush === brush) return
    this.rasterBrush = brush
    this.emitSession('brush-mode')
  }

  private toDocument(event: {
    clientX: number
    clientY: number
  }): Point | null {
    return clientToDocument(
      { x: event.clientX, y: event.clientY },
      this.viewer.getBoundingClientRect(),
      { width: this.width, height: this.height },
    )
  }

  private sample(
    event: PointerEvent,
    settings: BrushSettings,
  ): BrushSample | null {
    const point = this.toDocument(event)
    return point && { ...point, pressure: samplePressure(event, settings) }
  }

  brushMode(): 'wasm' | 'canvas' {
    return this.rasterBrush ? 'wasm' : 'canvas'
  }

  begin(event: PointerEvent, settings: BrushSettings): boolean {
    if (!this.allow('begin')) return false
    if (
      this.activeStroke ||
      (event.pointerType === 'mouse' && event.button !== 0)
    )
      return false
    const layer = this.document.activeLayer
    if (!layer.visible || layer.locked) return false
    const point = this.sample(event, settings)
    if (!point) return false
    const stroke: Stroke = {
      layerId: layer.id,
      before: encodeLayer(layer.raster),
      settings,
      last: point,
      region: null,
    }
    this.activeStroke = stroke
    this.setState('drawing')
    return this.paintSegment(stroke, point, point)
  }

  move(event: PointerEvent) {
    const stroke = this.activeStroke
    if (!stroke) return
    const samples = event.getCoalescedEvents?.() ?? []
    for (const item of samples.length ? samples : [event]) {
      const point = this.sample(item, stroke.settings)
      if (!point) continue
      const alpha = 1 - stroke.settings.stabilize / 115
      const smooth: BrushSample = {
        x: stroke.last.x + (point.x - stroke.last.x) * alpha,
        y: stroke.last.y + (point.y - stroke.last.y) * alpha,
        pressure: point.pressure,
      }
      const from = stroke.last
      stroke.last = smooth
      if (!this.paintSegment(stroke, from, smooth)) return
    }
  }

  end() {
    const stroke = this.activeStroke
    if (!stroke || !this.doc) return
    this.activeStroke = null
    this.setState('idle')
    // A stroke beside the canvas leaves no undo step and nothing to save.
    if (stroke.region) {
      const layer = this.doc.layers.find((l) => l.id === stroke.layerId)!
      this.history.add({
        layerId: layer.id,
        before: stroke.before,
        after: encodeLayer(layer.raster),
      })
      this.emitDocument({
        kind: 'pixels',
        layerId: layer.id,
        rect: stroke.region,
      })
      this.emitSession('history')
    }
    this.renderer.markStats(this.stats())
  }

  // Paints on the layer the stroke started on. Returns false when the stroke had
  // to be abandoned.
  private paintSegment(
    stroke: Stroke,
    from: BrushSample,
    to: BrushSample,
  ): boolean {
    const doc = this.document
    const layer = doc.layers.find((l) => l.id === stroke.layerId)!
    const { width, height } = doc.meta
    const brush = stroke.settings
    const region = clipRect(
      footprintBounds(from, to, Math.max(1, brush.size)),
      width,
      height,
    )
    if (!region) return true
    if (!stroke.region) markLayerChanged(layer.raster)
    if (this.rasterBrush && suitsRustBrush(brush)) {
      try {
        this.rasterBrush.paint(layer.raster.ctx, from, to, brush, region)
      } catch (error) {
        this.rasterBrush = null
        this.emitSession('brush-mode')
        if (!(error instanceof BrushComputeError)) {
          // The layer may hold a partial write.
          void this.abortStroke(stroke)
          return false
        }
        // Nothing was written, so Canvas 2D can paint the same segment.
        console.warn('Inkspace Rust/WASM brush failed; using Canvas 2D.', error)
        paintCanvasSegment(layer.raster.ctx, from, to, brush)
      }
    } else paintCanvasSegment(layer.raster.ctx, from, to, brush)
    doc.markPixels(layer.id, region)
    stroke.region = unionRect(stroke.region, region)
    this.renderer.invalidate(region)
    return true
  }

  // Puts the layer back as it was before a stroke whose brush write failed.
  private async abortStroke(stroke: Stroke) {
    this.activeStroke = null
    let restored: boolean
    try {
      restored = await this.restore(stroke.layerId, stroke.before)
    } catch {
      // Saving the damaged layer would overwrite the last good copy, so autosave
      // pauses.
      this._integrity = 'suspect'
      this.emitSession('integrity')
      this.onNotice?.(STROKE_NOT_UNDONE_MESSAGE)
      return
    }
    if (restored) this.onNotice?.(STROKE_UNDONE_MESSAGE)
  }

  // Puts earlier pixels back on a layer. They are drawn into a new raster first,
  // so a failure leaves the layer as it was. Returns false when a newer operation
  // took over.
  private async restore(layerId: string, png: string): Promise<boolean> {
    const doc = this.document
    const generation = ++this.generation
    this.setState('restoring')
    let image: DecodedImage | null
    try {
      image = png ? await this.decode(png) : null
    } catch (error) {
      if (this.isStale(generation)) return false
      this.setState('idle')
      throw error
    }
    if (this.isStale(generation) || this.doc !== doc) return false
    const { width, height } = doc.meta
    let temp: RasterSurface | null = null
    try {
      this.lastPeak = this.rasters.estimate({
        kind: 'restore',
        current: this.documentSize(),
      }).peak
      temp = this.rasters.create(width, height, 'temp')
      drawLayerImage(temp, image, png)
    } catch (error) {
      temp?.release()
      this.setState('idle')
      throw error
    }
    const { old } = doc.replaceRaster(layerId, temp, { restore: true })
    old.release()
    this.setState('idle')
    this.renderer.invalidate()
    return true
  }

  async undo() {
    if (!this.allow('undo')) return
    const entry = this.history.nextUndo()
    if (!entry || !this.hasLayer(entry.layerId)) return
    if (!(await this.restore(entry.layerId, entry.before))) return
    this.history.confirmUndo()
    this.emitRestored(entry.layerId)
  }

  async redo() {
    if (!this.allow('undo')) return
    const entry = this.history.nextRedo()
    if (!entry || !this.hasLayer(entry.layerId)) return
    if (!(await this.restore(entry.layerId, entry.after))) return
    this.history.confirmRedo()
    this.emitRestored(entry.layerId)
  }

  private hasLayer(id: string) {
    return !!this.doc?.layers.some((l) => l.id === id)
  }

  private emitRestored(layerId: string) {
    this.emitDocument({ kind: 'pixels', layerId, rect: this.wholeCanvas() })
    this.emitSession('history')
  }

  serialize(): DrawingDocument {
    this.allow('serialize')
    return toDrawingDocument(this.document, encodeLayer)
  }

  async exportPNG() {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    const doc = this.document
    const { width, height, background, dpi } = doc.meta
    // Allowed even over the budget, so artwork can always be rescued.
    this.lastPeak = this.rasters.estimate({
      kind: 'export',
      current: this.documentSize(),
    }).peak
    const target = this.rasters.create(width, height, 'temp')
    try {
      compositeRegion(target.ctx, doc.layers, background, this.wholeCanvas())
      return withDensity(await encodePNG(target.canvas), dpi)
    } finally {
      target.release()
    }
  }

  // Safe in every state. Operations still running stop when they resume.
  dispose() {
    if (this._state === 'disposed') return
    this.generation++
    this.releaseInflight()
    this.renderer.dispose()
    this.activeStroke = null
    this.history.clear()
    if (this.doc) releaseLayers(this.doc)
    this.doc = null
    this.setState('disposed')
    this.onDocumentChange = null
    this.onSessionChange = null
    this.onNotice = null
    this.onMemoryChange = null
  }
}
