// The drawing engine facade: the only object the Vue editor talks to. It
// owns the open document, the renderer, the raster factory, the current
// stroke and the undo history, and it runs every operation through one
// lifecycle so that no failed, cancelled or outdated operation can change
// the document.
//
// Lifecycle: `empty` (no document), `idle`, `opening`, `drawing`,
// `restoring` (undo or redo is decoding) and `disposed`. Every asynchronous
// operation takes a new generation number when it starts and checks it
// after each await; if the number has moved on, the operation gives up
// quietly and leaves state, document, history and notifications alone,
// because a newer operation owns them now.
import {
  DocumentState,
  type DocumentChange,
  type DocumentMeta,
  type Background,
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
  denormalizeLayer,
  normalizeLayer,
  validateDocument,
  type DrawingDocument,
  type LayerInfo,
  type LayerProps,
} from '../document/drawing-document'
import { withDensity } from '../raster/png-density'
import {
  RASTER_BUDGET_CEILING,
  RasterBudgetError,
  budgetFor,
  createCanvasRasterFactory,
  type CapacityEstimate,
  type CapacityRequest,
  type RasterFactory,
  type RasterSurface,
} from '../raster/raster-factory'
import {
  Renderer,
  compositeRegion,
  type FrameScheduler,
} from '../rendering/renderer'
import { BrushComputeError, type RasterBrush } from '../brush/wasm-brush'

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
const HISTORY_LIMIT = 12

type BrushSettings = {
  color: string
  size: number
  opacity: number
  stabilize: number
  eraser: boolean
  curve: number
  pressure: boolean
  spacing: number
  hardness: number
}
type Sample = { x: number; y: number; pressure: number }
type Stroke = {
  layerId: string
  before: string
  settings: BrushSettings
  last: Sample
  // Everything the stroke painted so far; null while it painted nothing.
  region: Rect | null
}
type HistoryEntry = { layerId: string; before: string; after: string }
type Decoded = CanvasImageSource & { width: number; height: number }
type Decoder = (url: string) => Promise<Decoded>

export interface EngineOptions {
  rasters?: RasterFactory
  scheduler?: FrameScheduler
  decode?: Decoder
  // Defaults to the `inkspace:perf` local storage flag: '1' records
  // performance entries, 'full' also forces full redraws for comparison.
  instrument?: 'off' | '1' | 'full'
  context?: CanvasRenderingContext2D
  // Checks document invariants after every change; on in development and tests.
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

// Operation kinds for the lifecycle table.
type Kind =
  'structural' | 'property' | 'active' | 'serialize' | 'begin' | 'undo'

// The same immutable PNG snapshot can back a history entry and several
// saves, so it is encoded once per canvas until the pixels change.
const snapshots = new WeakMap<HTMLCanvasElement, string>()
function snapshot(canvas: HTMLCanvasElement) {
  const existing = snapshots.get(canvas)
  if (existing !== undefined) return existing
  const png = canvas.toDataURL('image/png')
  snapshots.set(canvas, png)
  return png
}

function decodeImage(url: string): Promise<Decoded> {
  const image = new Image()
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not decode a raster layer'))
    image.src = url
  })
}

// Draws a decoded layer image into a raster. Images smaller or larger than
// the document (after a canvas resize) are drawn at the top left.
function drawInto(raster: RasterSurface, image: Decoded | null, url: string) {
  const { canvas, ctx } = raster
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, raster.width, raster.height)
  if (image) ctx.drawImage(image, 0, 0)
  ctx.restore()
  // A snapshot is only valid if it has exactly the raster's dimensions.
  if (!image) snapshots.set(canvas, '')
  else if (image.width === raster.width && image.height === raster.height)
    snapshots.set(canvas, url)
  else snapshots.delete(canvas)
}

function readFlag(): 'off' | '1' | 'full' {
  try {
    const v = globalThis.localStorage?.getItem('inkspace:perf')
    return v === '1' || v === 'full' ? v : 'off'
  } catch {
    return 'off'
  }
}

function defaultFactory() {
  const memory = (globalThis.navigator as { deviceMemory?: number } | undefined)
    ?.deviceMemory
  return createCanvasRasterFactory(budgetFor(RASTER_BUDGET_CEILING, memory))
}

export class DrawingEngine {
  private readonly viewer: HTMLCanvasElement
  private readonly display: CanvasRenderingContext2D
  private readonly rasters: RasterFactory
  private readonly renderer: Renderer
  private readonly decode: Decoder
  private readonly verify: boolean
  private doc: DocumentState | null = null
  private _state: EngineState = 'empty'
  private generation = 0
  private inflight: { gen: number; rasters: RasterSurface[] } | null = null
  private activeStroke: Stroke | null = null
  private history: HistoryEntry[] = []
  private future: HistoryEntry[] = []
  private rasterBrush: RasterBrush | null = null
  private _session = 0
  private _integrity: Integrity = 'ok'
  private lastPeak = 0
  private idleWaiters: (() => void)[] = []
  private memoryReport = { queued: false, bytes: 0 }

  onDocumentChange: ((change: DocumentChange) => void) | null = null
  onSessionChange: ((change: SessionChange) => void) | null = null
  // Messages for the user, such as the result of a failed brush write.
  onNotice: ((message: string) => void) | null = null
  // The memory in use has changed, so earlier estimates are out of date.
  // Kept apart from session changes: those redraw panels, which create
  // preview rasters, and reporting those as a session change would never end.
  onMemoryChange: (() => void) | null = null

  constructor(viewer: HTMLCanvasElement, options: EngineOptions = {}) {
    this.viewer = viewer
    const ctx = options.context ?? viewer.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D not available')
    this.display = ctx
    this.rasters = options.rasters ?? defaultFactory()
    this.rasters.onChange = () => this.reportMemory()
    this.decode = options.decode ?? decodeImage
    this.verify = options.checkInvariants ?? !!import.meta.env?.DEV
    const flag = options.instrument ?? readFlag()
    this.renderer = new Renderer(viewer, ctx, {
      factory: this.rasters,
      scheduler: options.scheduler,
      fullFrames: flag === 'full',
      instrument: flag !== 'off',
    })
  }

  // ---- State and notifications ------------------------------------------

  state(): EngineState {
    return this._state
  }
  get disposed() {
    return this._state === 'disposed'
  }
  // Increases on every successful open, so saves can tell documents apart
  // even when the same project is closed and opened again.
  session() {
    return this._session
  }
  integrity(): Integrity {
    return this._integrity
  }

  // Resolves when no open, stroke or restore is running.
  whenIdle(): Promise<void> {
    if (!['opening', 'drawing', 'restoring'].includes(this._state))
      return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  private setState(next: EngineState) {
    if (this._state === next) return
    this._state = next
    this.emitSession('state')
    if (next !== 'opening' && next !== 'drawing' && next !== 'restoring') {
      const waiters = this.idleWaiters
      this.idleWaiters = []
      for (const w of waiters) w()
    }
  }

  private emitDocument(change: DocumentChange) {
    this.check()
    this.onDocumentChange?.(change)
  }
  private emitSession(change: SessionChange) {
    this.onSessionChange?.(change)
  }

  // Waits for the current step to end, so a raster that is created and
  // released within it, such as a preview, is not reported at all.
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

  private check() {
    if (!this.verify || !this.doc) return
    this.doc.checkInvariants(this.rasters)
    const expected =
      this.doc.layers.length + (this.inflight?.rasters.length ?? 0)
    if (this._state === 'idle' && this.rasters.live !== expected)
      throw new Error(
        `Raster leak: ${this.rasters.live} live, ${expected} expected`,
      )
  }

  // Applies the lifecycle table. Returns false when the call should quietly
  // do nothing; throws when it must be refused.
  private allow(kind: Kind): boolean {
    const s = this._state
    if (s === 'disposed') throw new Error(DISPOSED_MESSAGE)
    if (s === 'empty') {
      if (kind === 'active' || kind === 'begin' || kind === 'undo') return false
      throw new Error(NO_DOCUMENT_MESSAGE)
    }
    if (kind === 'undo') return s === 'idle'
    if (kind === 'begin') return s === 'idle'
    if (s === 'idle') return true
    if (s === 'opening') {
      if (kind === 'serialize') {
        if (!this.doc) throw new Error(NO_DOCUMENT_MESSAGE)
        return true
      }
      throw new Error(BUSY_MESSAGE)
    }
    // drawing or restoring
    if (kind === 'structural' || kind === 'serialize')
      throw new Error(BUSY_MESSAGE)
    return true
  }

  private get document(): DocumentState {
    if (!this.doc) throw new Error(NO_DOCUMENT_MESSAGE)
    return this.doc
  }

  private stale(gen: number) {
    return gen !== this.generation || this._state === 'disposed'
  }
  private staleResult(): OpenResult {
    return this._state === 'disposed' ? 'disposed' : 'superseded'
  }

  private releaseInflight() {
    if (!this.inflight) return
    for (const r of this.inflight.rasters) r.release()
    this.inflight = null
  }

  // ---- Opening documents --------------------------------------------------

  private static sizeOf(data: DrawingDocument) {
    return {
      width: data.width,
      height: data.height,
      layers: data.layers.length,
    }
  }

  // Estimates the memory needed to open a project, for the warning shown
  // before an over-budget project is opened.
  estimateOpen(data: DrawingDocument): CapacityEstimate {
    validateDocument(data)
    return this.rasters.estimate({
      kind: 'open',
      next: DrawingEngine.sizeOf(data),
    })
  }

  // Estimates the memory a new one-layer canvas needs next to the open
  // project. Only reports; `open` still refuses a canvas over the budget.
  estimateNew(size: { width: number; height: number }): CapacityEstimate {
    return this.rasters.estimate({
      kind: 'new',
      next: { width: size.width, height: size.height, layers: 1 },
    })
  }

  // Refuses an operation that would exceed the memory budget, before any
  // preparation starts. Returns the estimate when it fits.
  checkCapacity(request: CapacityRequest): CapacityEstimate {
    return this.rasters.check(request)
  }

  // Makes an open that is still decoding give up. The editor calls this
  // when a newer request starts, so an older request's open can never
  // complete later, even if the newer request is then cancelled.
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
      // Called right after the new document has replaced the old one. From
      // then on the open cannot be cancelled. Must not throw.
      onCommitted?: () => void
    } = {},
  ): Promise<OpenResult> {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    if (this._state === 'drawing') this.end()
    const gen = ++this.generation
    // Supersedes any open still decoding and frees its rasters before this
    // open allocates anything.
    this.releaseInflight()
    this.setState('opening')
    try {
      validateDocument(data)
      const layers = data.layers.map(normalizeLayer)
      const next = DrawingEngine.sizeOf(data)
      const estimate = this.rasters.estimate(
        options.growth ? { kind: 'new', next } : { kind: 'open', next },
      )
      if (estimate.over && (options.growth || !options.allowOverBudget))
        throw new RasterBudgetError(estimate)
      this.lastPeak = estimate.peak
      const inflight = { gen, rasters: [] as RasterSurface[] }
      this.inflight = inflight
      for (const layer of layers) {
        const raster = this.rasters.create(data.width, data.height)
        inflight.rasters.push(raster)
        const image = layer.png ? await this.decode(layer.png) : null
        if (this.stale(gen)) return this.staleResult()
        drawInto(raster, image, layer.png)
      }
      const meta: DocumentMeta = {
        id: data.id,
        ...(data.cloudId !== undefined ? { cloudId: data.cloudId } : {}),
        title: data.title,
        width: data.width,
        height: data.height,
        dpi: data.dpi ?? 96,
        background: (data.background ?? '#ffffff') as Background,
      }
      const doc = DocumentState.fromLayers(
        meta,
        layers.map((l, i) => ({
          id: l.id,
          props: {
            name: l.name,
            visible: l.visible,
            opacity: l.opacity,
            locked: l.locked,
            blend: l.blend,
          },
          raster: inflight.rasters[i],
        })),
      )
      this.inflight = null
      const previous = this.doc
      try {
        this.renderer.attach(doc)
      } catch (error) {
        // Put the previous document back on screen. If even that fails,
        // the previous document still stays the authoritative one.
        try {
          this.renderer.attach(previous)
        } catch {
          /* the display is stale, but no state was changed */
        }
        for (const l of doc.layers) l.raster.release()
        throw error
      }
      this.doc = doc
      options.onCommitted?.()
      this.activeStroke = null
      this.history = []
      this.future = []
      if (previous) for (const l of previous.layers) l.raster.release()
      this._session++
      this._integrity = 'ok'
      this.setState('idle')
      this.check()
      this.emitSession('session')
      this.emitSession('active-layer')
      this.emitSession('history')
      this.emitSession('integrity')
      this.renderer.markStats(this.stats())
      return 'opened'
    } catch (error) {
      // A late failure of an outdated open is no longer anyone's concern.
      if (this.stale(gen)) return this.staleResult()
      this.releaseInflight()
      this.setState(this.doc ? 'idle' : 'empty')
      throw error
    }
  }

  // ---- Reading -----------------------------------------------------------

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
    return this._state === 'idle' && this.history.length > 0
  }
  canRedo() {
    return this._state === 'idle' && this.future.length > 0
  }
  strokes() {
    return this.history.map(
      (h) => this.doc?.layers.find((l) => l.id === h.layerId)?.name,
    )
  }

  preview(id?: string, width = 360): string | undefined {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    if (!this.doc) return undefined
    // Panels re-render while a stroke or undo runs. Encoding then would
    // repeat at the end, so they keep the last image until the change lands.
    const busy = this._state === 'drawing' || this._state === 'restoring'
    return this.renderer.preview(id, width, busy)
  }

  pick(event: PointerEvent): string | undefined {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    // With no document the screen shows only the empty background.
    if (!this.doc) return undefined
    this.renderer.flush()
    const point = this.toDocument(event) ?? { x: 0, y: 0 }
    const x = Math.min(this.width - 1, Math.max(0, Math.floor(point.x)))
    const y = Math.min(this.height - 1, Math.max(0, Math.floor(point.y)))
    return (
      '#' +
      Array.from(this.display.getImageData(x, y, 1, 1).data.slice(0, 3), (v) =>
        v.toString(16).padStart(2, '0'),
      ).join('')
    )
  }

  stats(): EngineStats {
    const doc = this.doc
    const b = doc ? doc.meta.width * doc.meta.height * 4 : 0
    const c = this.renderer.counters()
    return {
      live: this.rasters.live,
      liveBytes: this.rasters.liveBytes,
      steadyBytes: doc ? (doc.layers.length + 1) * b : 0,
      peakBytes: this.lastPeak,
      budget: this.rasters.budget,
      historyBytes: this.history.reduce(
        (sum, h) => sum + h.before.length + h.after.length,
        0,
      ),
      layers: doc?.layers.length ?? 0,
      ...c,
    }
  }

  // ---- Metadata and layer properties -------------------------------------

  updateMeta(patch: { title?: string; cloudId?: string | null }) {
    this.allow('property')
    const change = this.document.updateMeta(patch)
    if (change) this.emitDocument(change)
    return !!change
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

  // ---- Structure ----------------------------------------------------------

  private grow() {
    const { width, height } = this.document.meta
    this.rasters.check({
      kind: 'grow',
      current: { width, height, layers: this.document.layers.length },
    })
  }

  private clearHistory() {
    const had = this.history.length || this.future.length
    this.history = []
    this.future = []
    if (had) this.emitSession('history')
  }

  addLayer() {
    this.allow('structural')
    const doc = this.document
    if (doc.layers.length >= MAX_LAYERS) throw new Error('Maximum 40 layers')
    this.grow()
    const raster = this.rasters.create(doc.meta.width, doc.meta.height)
    snapshots.set(raster.canvas, '')
    const index = doc.layers.findIndex((l) => l.id === doc.activeLayer.id) + 1
    const id = crypto.randomUUID()
    const change = doc.insertLayer(
      {
        id,
        props: {
          name: `Layer ${doc.layers.length + 1}`,
          visible: true,
          opacity: 1,
          locked: false,
          blend: 'source-over',
        },
        raster,
      },
      index,
    )
    doc.setActive(id)
    this.renderer.invalidate()
    this.emitDocument(change)
    this.emitSession('active-layer')
  }

  duplicate() {
    this.allow('structural')
    const doc = this.document
    if (doc.layers.length >= MAX_LAYERS) throw new Error('Maximum 40 layers')
    this.grow()
    const source = doc.activeLayer
    const raster = this.rasters.create(doc.meta.width, doc.meta.height)
    raster.ctx.drawImage(source.raster.canvas, 0, 0)
    snapshots.set(raster.canvas, snapshot(source.raster.canvas))
    const id = crypto.randomUUID()
    const index = doc.layers.findIndex((l) => l.id === source.id) + 1
    const change = doc.insertLayer(
      {
        id,
        props: {
          name: source.name + ' copy',
          visible: true,
          opacity: source.opacity,
          locked: false,
          blend: source.blend,
        },
        raster,
      },
      index,
    )
    doc.setActive(id)
    this.renderer.invalidate()
    this.emitDocument(change)
    this.emitSession('active-layer')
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

  // Merges the active layer into the one below. The result is composited
  // into a new raster first; the document changes only after that worked.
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
    this.grow()
    const { width, height } = doc.meta
    const result = this.rasters.create(width, height, 'temp')
    try {
      compositeRegion(result.ctx, [lower, top], 'transparent', {
        x: 0,
        y: 0,
        width,
        height,
      })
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

  // ---- Strokes -------------------------------------------------------------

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

  private sample(event: PointerEvent, settings: BrushSettings): Sample | null {
    const point = this.toDocument(event)
    if (!point) return null
    return {
      ...point,
      pressure: !settings.pressure
        ? 1
        : event.pointerType === 'pen'
          ? Math.max(0.08, event.pressure ** (settings.curve ?? 1))
          : 0.75,
    }
  }

  // The brush now in use, for the footer label.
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
      before: snapshot(layer.raster.canvas),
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
      const smooth: Sample = {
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
    // A stroke that never touched the canvas leaves no trace: no undo step
    // and nothing for autosave to write.
    if (stroke.region) {
      const layer = this.doc.layers.find((l) => l.id === stroke.layerId)!
      this.history.push({
        layerId: layer.id,
        before: stroke.before,
        after: snapshot(layer.raster.canvas),
      })
      if (this.history.length > HISTORY_LIMIT) this.history.shift()
      this.future = []
      this.emitDocument({
        kind: 'pixels',
        layerId: layer.id,
        rect: stroke.region,
      })
      this.emitSession('history')
    }
    this.renderer.markStats(this.stats())
  }

  private useWasm(brush: BrushSettings) {
    return !!this.rasterBrush && brush.hardness === 100 && brush.spacing === 18
  }

  // Paints one segment of a stroke on the layer the stroke started on, then
  // redraws only the area the brush can reach. Returns false when the
  // stroke had to be abandoned.
  private paintSegment(stroke: Stroke, from: Sample, to: Sample): boolean {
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
    // The cached snapshot no longer matches once pixels change.
    if (!stroke.region) snapshots.delete(layer.raster.canvas)
    if (this.useWasm(brush)) {
      try {
        this.rasterBrush!.paint(layer.raster.ctx, from, to, brush, region)
      } catch (error) {
        this.rasterBrush = null
        this.emitSession('brush-mode')
        if (!(error instanceof BrushComputeError)) {
          // The layer may hold part of a write, so the stroke is undone.
          void this.abortStroke(stroke)
          return false
        }
        // Nothing was written, so Canvas 2D paints the segment instead,
        // exactly once.
        console.warn('Inkspace Rust/WASM brush failed; using Canvas 2D.', error)
        this.stampSegment(layer.raster, from, to, brush)
      }
    } else this.stampSegment(layer.raster, from, to, brush)
    doc.markPixels(layer.id, region)
    stroke.region = unionRect(stroke.region, region)
    this.renderer.invalidate(region)
    return true
  }

  // Ends a stroke whose brush write failed, putting the layer back as it
  // was when the stroke began. The user is only told the stroke was undone
  // if that really happened.
  private async abortStroke(stroke: Stroke) {
    this.activeStroke = null
    let restored: boolean
    try {
      restored = await this.restore(stroke.layerId, stroke.before)
    } catch {
      // The layer is now neither the saved state nor a finished stroke.
      // Saving it would overwrite the last good copy, so writes pause.
      this._integrity = 'suspect'
      this.emitSession('integrity')
      this.onNotice?.(STROKE_NOT_UNDONE_MESSAGE)
      return
    }
    if (restored) this.onNotice?.(STROKE_UNDONE_MESSAGE)
  }

  // Canvas 2D stamps along a segment; a segment of one point is one dab.
  private stampSegment(
    raster: RasterSurface,
    from: Sample,
    to: Sample,
    brush: BrushSettings,
  ) {
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    if (length === 0) return this.stamp(raster, to, brush)
    const spacing = Math.max(1, (brush.size * brush.spacing) / 100)
    const steps = Math.max(1, Math.ceil(length / spacing))
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      this.stamp(
        raster,
        {
          x: from.x + (to.x - from.x) * t,
          y: from.y + (to.y - from.y) * t,
          pressure: from.pressure + (to.pressure - from.pressure) * t,
        },
        brush,
      )
    }
  }

  private stamp(raster: RasterSurface, point: Sample, brush: BrushSettings) {
    const ctx = raster.ctx
    const size = Math.max(
      1,
      brush.size * (0.18 + 0.82 * Math.pow(point.pressure, 0.75)),
    )
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = brush.eraser
      ? 'destination-out'
      : 'source-over'
    ctx.globalAlpha = brush.opacity / 100
    ctx.fillStyle = brush.eraser ? '#000000' : brush.color
    if (brush.hardness < 100) {
      const g = ctx.createRadialGradient(
        point.x,
        point.y,
        0,
        point.x,
        point.y,
        size / 2,
      )
      g.addColorStop(brush.hardness / 100, brush.color)
      g.addColorStop(1, brush.color + '00')
      ctx.fillStyle = g
    }
    ctx.beginPath()
    ctx.arc(point.x, point.y, size / 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // ---- Undo and redo ---------------------------------------------------

  // Puts earlier pixels back on a layer. The image is decoded and drawn into
  // a new raster first; the layer's raster is swapped only when that worked,
  // so a failure leaves the layer as it was. Returns false when a newer
  // operation (an open, or dispose) took over while decoding.
  private async restore(layerId: string, png: string): Promise<boolean> {
    const doc = this.document
    const gen = ++this.generation
    this.setState('restoring')
    let image: Decoded | null
    try {
      image = png ? await this.decode(png) : null
    } catch (error) {
      if (this.stale(gen)) return false
      this.setState('idle')
      throw error
    }
    if (this.stale(gen) || this.doc !== doc) return false
    const { width, height } = doc.meta
    let temp: RasterSurface | null = null
    try {
      this.lastPeak = this.rasters.estimate({
        kind: 'restore',
        current: { width, height, layers: doc.layers.length },
      }).peak
      temp = this.rasters.create(width, height, 'temp')
      drawInto(temp, image, png)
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
    const entry = this.history[this.history.length - 1]
    if (!entry || !this.doc?.layers.some((l) => l.id === entry.layerId)) return
    if (!(await this.restore(entry.layerId, entry.before))) return
    this.history.pop()
    this.future.push(entry)
    this.emitDocument({
      kind: 'pixels',
      layerId: entry.layerId,
      rect: { x: 0, y: 0, width: this.width, height: this.height },
    })
    this.emitSession('history')
  }

  async redo() {
    if (!this.allow('undo')) return
    const entry = this.future[this.future.length - 1]
    if (!entry || !this.doc?.layers.some((l) => l.id === entry.layerId)) return
    if (!(await this.restore(entry.layerId, entry.after))) return
    this.future.pop()
    this.history.push(entry)
    this.emitDocument({
      kind: 'pixels',
      layerId: entry.layerId,
      rect: { x: 0, y: 0, width: this.width, height: this.height },
    })
    this.emitSession('history')
  }

  // ---- Saving and export -----------------------------------------------

  serialize(): DrawingDocument {
    this.allow('serialize')
    const doc = this.document
    const m = doc.meta
    const out: DrawingDocument = {
      version: 1,
      id: m.id,
      ...(m.cloudId !== undefined ? { cloudId: m.cloudId } : {}),
      title: m.title,
      width: m.width,
      height: m.height,
      background: m.background,
      dpi: m.dpi,
      layers: doc.layers.map((l) =>
        denormalizeLayer({
          id: l.id,
          name: l.name,
          visible: l.visible,
          opacity: l.opacity,
          locked: l.locked,
          blend: l.blend,
          png: snapshot(l.raster.canvas),
        }),
      ),
    }
    return out
  }

  async exportPNG() {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    const doc = this.document
    const { width, height, background, dpi } = doc.meta
    // Export is always allowed, even over the budget, so artwork can be
    // rescued; only a real allocation failure stops it.
    this.lastPeak = this.rasters.estimate({
      kind: 'export',
      current: { width, height, layers: doc.layers.length },
    }).peak
    const target = this.rasters.create(width, height, 'temp')
    try {
      compositeRegion(target.ctx, doc.layers, background, {
        x: 0,
        y: 0,
        width,
        height,
      })
      const file = await new Promise<Blob>((resolve, reject) =>
        target.canvas.toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(Error('Could not encode PNG')),
          'image/png',
        ),
      )
      return withDensity(file, dpi)
    } finally {
      target.release()
    }
  }

  // ---- Disposal --------------------------------------------------------

  // Releases everything. Safe in every state and when called twice;
  // operations still running give up when they resume.
  dispose() {
    if (this._state === 'disposed') return
    this.generation++
    this.releaseInflight()
    this.renderer.dispose()
    this.activeStroke = null
    this.history = []
    this.future = []
    if (this.doc) for (const l of this.doc.layers) l.raster.release()
    this.doc = null
    this.setState('disposed')
    this.onDocumentChange = null
    this.onSessionChange = null
    this.onNotice = null
    this.onMemoryChange = null
  }
}
