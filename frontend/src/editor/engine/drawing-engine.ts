import { DocumentState, type DocumentChange } from '../document/document-state'
import {
  clipRect,
  footprintBounds,
  unionRect,
  type Point,
  type Rect,
  type Size,
} from '../geometry'
import {
  assertBounds,
  cutBytes,
  isSameCanvas,
  movedArea,
  reversed,
} from '../document/canvas-bounds'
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
  countImages,
  rasterBytes,
  steadyBytes,
  type BoundsRequest,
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
import {
  Renderer,
  type DisplayContainer,
  type FrameScheduler,
} from '../rendering/renderer'
import { toMeta, toNewLayer } from './document-conversion'
import {
  BUSY_MESSAGE,
  EngineDocument,
  CLOSED_MESSAGE,
  type DocumentHost,
  type Integrity,
} from './engine-document'
import { commitBounds, prepareBounds } from './bounds-change'
import type {
  BoundsAction,
  BoundsStep,
  EditStep,
  Properties,
} from './edit-history'

export { BUSY_MESSAGE, type Integrity }

export type EngineState =
  'empty' | 'idle' | 'opening' | 'drawing' | 'restoring' | 'disposed'
export type OpenResult = 'opened' | 'superseded' | 'disposed'
export type SessionChange =
  'active-layer' | 'state' | 'history' | 'brush-mode' | 'integrity' | 'session'

export const NO_DOCUMENT_MESSAGE = 'No document is open'
const DISPOSED_MESSAGE = 'The drawing engine was closed'
export const STROKE_UNDONE_MESSAGE =
  'The brush failed and the stroke was undone.'
export const STROKE_NOT_UNDONE_MESSAGE =
  'The brush failed and the stroke could not be undone. Autosave is paused so your saved copy stays as it was. Export a PNG or download the project to keep what is on screen.'

type Stroke = {
  document: EngineDocument
  layerId: string
  before: string
  settings: BrushSettings
  last: BrushSample
  // Everything painted so far; null while the stroke painted nothing.
  region: Rect | null
  // The painted area of the layer before the stroke.
  paintedBefore: Rect | null
}

// One undo step, as the history panel names it.
export type StepInfo =
  | { kind: 'stroke'; layer?: string }
  | { kind: BoundsAction; to: Size }
  | ({ kind: 'properties' } & Properties)

// A position in the window, as pointer events have it.
type ClientPosition = { clientX: number; clientY: number }

export interface EngineOptions {
  // Null while the document is not shown, so nothing is painted at a wrong position.
  toDocument: (client: ClientPosition) => Point | null
  rasters?: RasterFactory
  scheduler?: FrameScheduler
  decode?: ImageDecoder
  // '1' records performance entries; 'full' also redraws everything each frame,
  // for comparison. Defaults to the `inkspace:perf` local storage flag.
  instrument?: 'off' | '1' | 'full'
  // Makes the canvas on the screen. Tests replace it.
  createDisplay?: () => HTMLCanvasElement
  // On by default in development.
  checkInvariants?: boolean
}

export interface EngineStats {
  live: number
  liveBytes: number
  steadyBytes: number
  peakBytes: number
  budget: number
  layers: number
  frames: number
  compositedPixels: number
  encodes: number
}

type Operation = 'structural' | 'property' | 'active' | 'begin' | 'undo'

const BUSY_STATES: readonly EngineState[] = ['opening', 'drawing', 'restoring']

const sizeOf = (doc: { width: number; height: number; layers: unknown[] }) => ({
  width: doc.width,
  height: doc.height,
  layers: doc.layers.length,
})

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

// Holds the pixels of all open documents and shows one of them. Which documents are
// open is decided by the caller; nothing is opened, shown or closed by itself. Each
// asynchronous operation takes a new generation number and stops, changing nothing,
// once a newer one started.
export class DrawingEngine {
  private readonly rasters: RasterFactory
  private readonly renderer: Renderer
  private readonly decode: ImageDecoder
  private readonly toDocument: EngineOptions['toDocument']
  private readonly checksInvariants: boolean
  private readonly held = new Set<EngineDocument>()
  private active: EngineDocument | null = null
  private readonly host: DocumentHost
  private _state: EngineState = 'empty'
  private generation = 0
  private inflight: RasterSurface[] | null = null
  private activeStroke: Stroke | null = null
  private rasterBrush: RasterBrush | null = null
  private sessions = 0
  private encodes = 0
  private lastPeak = 0
  private idleWaiters: (() => void)[] = []
  private memoryReport = { queued: false, bytes: 0 }

  // Changes come with the document they belong to, which may not be the shown one.
  onDocumentChange:
    ((change: DocumentChange, document: EngineDocument) => void) | null = null
  onSessionChange:
    ((change: SessionChange, document: EngineDocument | null) => void) | null =
    null
  // Messages for the user.
  onNotice: ((message: string) => void) | null = null
  // Kept apart from session changes, which redraw panels: their previews change
  // memory again, so the notifications would never end.
  onMemoryChange: (() => void) | null = null

  // The engine puts its canvas into the container, and may exchange it later.
  constructor(container: DisplayContainer, options: EngineOptions) {
    this.rasters = options.rasters ?? createDefaultFactory()
    this.rasters.onChange = () => this.reportMemory()
    this.decode = options.decode ?? decodeImage
    this.toDocument = options.toDocument
    this.checksInvariants = options.checkInvariants ?? !!import.meta.env?.DEV
    const flag = options.instrument ?? readInstrumentFlag()
    this.renderer = new Renderer(container, {
      factory: this.rasters,
      scheduler: options.scheduler,
      fullFrames: flag === 'full',
      instrument: flag !== 'off',
      createDisplay: options.createDisplay,
    })
    this.host = {
      rasters: this.rasters,
      isEditing: (document) =>
        document === this.active &&
        (this._state === 'drawing' || this._state === 'restoring'),
      whenIdle: () => this.whenIdle(),
      changed: (document, change) => this.emitDocument(change, document),
      previewMade: () => void this.encodes++,
    }
  }

  get disposed() {
    return this._state === 'disposed'
  }
  // The shown document.
  get activeDocument(): EngineDocument | null {
    return this.active
  }
  // Every document whose pixels are in memory.
  documents(): EngineDocument[] {
    return [...this.held]
  }
  session() {
    return this.active?.session ?? 0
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

  private emitDocument(change: DocumentChange, document = this.shown) {
    this.assertConsistent()
    this.onDocumentChange?.(change, document)
  }
  private emitSession(change: SessionChange, document = this.active) {
    this.onSessionChange?.(change, document)
  }
  private emitShown() {
    for (const change of [
      'session',
      'active-layer',
      'history',
      'integrity',
    ] as const)
      this.emitSession(change)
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
    if (!this.checksInvariants) return
    if (this.active && !this.held.has(this.active))
      throw new Error('The shown document was closed')
    let expected = this.inflight?.length ?? 0
    for (const { content, history } of this.held) {
      content.checkInvariants(this.rasters)
      expected += content.layers.length + history.keptRasters()
    }
    if (
      (this._state === 'idle' || this._state === 'empty') &&
      this.rasters.live !== expected
    )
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
    // Properties and the active layer may also change while drawing or restoring.
    if (state === 'opening' || operation === 'structural')
      throw new Error(BUSY_MESSAGE)
    return true
  }

  private get shown(): EngineDocument {
    if (!this.active) throw new Error(NO_DOCUMENT_MESSAGE)
    return this.active
  }
  private get document(): DocumentState {
    return this.shown.content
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
    this.setState(this.active ? 'idle' : 'empty')
  }

  async open(
    data: DrawingDocument,
    options: {
      growth?: boolean
      allowOverBudget?: boolean
      // Runs right before the new document is shown. Throws to keep everything.
      mayShow?: () => void
      // The new document is shown, so the open can no longer be cancelled. Runs in
      // the same step. Must not throw.
      onCommitted?: (document: EngineDocument) => void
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
        if (
          image &&
          (image.width !== data.width || image.height !== data.height)
        )
          throw new Error(UNDECODABLE_LAYER)
        drawLayerImage(raster, image, layer.png)
      }
      const document = new EngineDocument(
        this.sessions + 1,
        DocumentState.fromLayers(
          toMeta(data),
          layers.map((layer, i) => toNewLayer(layer, inflight[i])),
        ),
        this.host,
      )
      options.mayShow?.()
      this.attach(document)
      this.inflight = null
      this.sessions++
      this.hold(document)
      this.active = document
      options.onCommitted?.(document)
      this.setState('idle')
      this.assertConsistent()
      this.emitShown()
      this.renderer.markStats(this.stats())
      return 'opened'
    } catch (error) {
      if (this.isStale(generation)) return this.staleResult()
      this.releaseInflight()
      this.setState(this.active ? 'idle' : 'empty')
      throw error
    }
  }

  // On failure, the shown document returns to the screen.
  private attach(next: EngineDocument | null) {
    try {
      this.renderer.attach(next?.content ?? null)
    } catch (error) {
      try {
        this.renderer.attach(this.active?.content ?? null)
      } catch {
        // Only the display is outdated; the engine still has the document.
      }
      throw error
    }
  }

  // Shows a document that is already in memory. Ends a stroke of the previous one, but
  // cannot interrupt an undo step. On failure, the previous one stays.
  show(document: EngineDocument) {
    this.assertHeld(document)
    if (this._state === 'restoring') throw new Error(BUSY_MESSAGE)
    if (this._state === 'drawing') this.end()
    if (document === this.active) return
    this.cancelPendingOpen()
    this.attach(document)
    this.active = document
    this.assertConsistent()
    this.emitShown()
  }

  // Releases a document. If it is the shown one, `next` is shown first, and nothing is
  // released if that fails. Operations of it that are still running stop.
  close(document: EngineDocument, next: EngineDocument | null = null) {
    if (document.closed) return
    this.assertHeld(document)
    const shown = document === this.active
    if (shown) {
      if (next) this.assertHeld(next)
      if (next === document) throw new Error(CLOSED_MESSAGE)
      if (this._state === 'opening') this.cancelPendingOpen()
      this.attach(next)
      this.generation++
      this.activeStroke = null
      this.active = next
    }
    this.letGo(document)
    if (!shown) return
    this.setState(next ? 'idle' : 'empty')
    this.assertConsistent()
    this.emitShown()
  }

  private hold(document: EngineDocument) {
    this.held.add(document)
    this.reserveDisplay()
  }
  private letGo(document: EngineDocument) {
    this.held.delete(document)
    document.release()
    this.reserveDisplay()
  }
  private reserveDisplay() {
    this.rasters.reserveDisplay(this.largestDisplay())
  }
  // Bytes of the display that the largest open document needs.
  private largestDisplay(except?: EngineDocument) {
    const sizes = this.documents()
      .filter((document) => document !== except)
      .map((document) => {
        const { width, height } = document.meta()
        return rasterBytes(width, height)
      })
    return Math.max(0, ...sizes)
  }

  private assertHeld(document: EngineDocument) {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    if (!this.held.has(document)) throw new Error(CLOSED_MESSAGE)
  }

  get width() {
    return this.active?.content.meta.width ?? 1280
  }
  get height() {
    return this.active?.content.meta.height ?? 800
  }
  list(): LayerInfo[] {
    return this.active?.content.info() ?? []
  }
  activeLayerId() {
    return this.active?.content.activeLayer.id ?? ''
  }
  canUndo() {
    return this._state === 'idle' && !!this.active?.history.canUndo
  }
  canRedo() {
    return this._state === 'idle' && !!this.active?.history.canRedo
  }
  // The steps that undo can take back, the oldest first.
  steps(): StepInfo[] {
    if (!this.active) return []
    return this.active.history.entries.map((step) => this.describe(step))
  }
  // What undo or redo would do next.
  nextStep(way: 'undo' | 'redo'): StepInfo | null {
    const history = this.active?.history
    const step = way === 'undo' ? history?.nextUndo() : history?.nextRedo()
    return step ? this.describe(step) : null
  }
  private describe(step: EditStep): StepInfo {
    if (step.kind === 'properties') return { kind: step.kind, ...step.after }
    if (step.kind === 'bounds') return { kind: step.action, to: step.to }
    const layer = this.shown.content.layers.find((l) => l.id === step.layerId)
    return { kind: step.kind, layer: layer?.name }
  }

  preview(id?: string, width?: number): string | undefined {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    return this.active?.preview(id, width)
  }

  pick(event: PointerEvent): string | undefined {
    if (this._state === 'disposed') throw new Error(DISPOSED_MESSAGE)
    if (!this.active) return undefined
    const point = this.toDocument(event) ?? { x: 0, y: 0 }
    const x = Math.min(this.width - 1, Math.max(0, Math.floor(point.x)))
    const y = Math.min(this.height - 1, Math.max(0, Math.floor(point.y)))
    const rgb = this.renderer.pixel(x, y).slice(0, 3)
    return (
      '#' + Array.from(rgb, (v) => v.toString(16).padStart(2, '0')).join('')
    )
  }

  // An estimate of known memory beside the rasters, for all documents. It is not the
  // memory of the browser. `snapshots` are the images of running saves.
  usage(snapshots: string[] = []) {
    const documents = this.documents()
    const [encodedLayers, history, notShared] = countImages(
      documents.flatMap((document) => document.encodedLayers()),
      documents.flatMap((document) => document.history.images()),
      snapshots,
    )
    return { encodedLayers, history, snapshots: notShared }
  }

  stats(): EngineStats {
    return {
      live: this.rasters.live,
      liveBytes: this.rasters.liveBytes,
      steadyBytes: this.active ? steadyBytes(this.documentSize()) : 0,
      peakBytes: this.lastPeak,
      budget: this.rasters.budget,
      layers: this.active?.content.layers.length ?? 0,
      encodes: this.encodes,
      ...this.renderer.counters(),
    }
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
    const { history } = this.shown
    const had = history.canUndo || history.canRedo
    history.clear()
    if (had) this.emitSession('history')
  }

  private insertAboveActive(
    props: LayerProps,
    raster: RasterSurface,
    painted: Rect | null,
  ) {
    const doc = this.document
    const index = doc.layers.findIndex((l) => l.id === doc.activeLayer.id) + 1
    const id = crypto.randomUUID()
    const change = doc.insertLayer({ id, props, raster, painted }, index)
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
      null,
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
      source.painted,
    )
  }

  removeLayer(id: string) {
    this.allow('structural')
    const { change, removed } = this.document.removeLayer(id)
    removed.raster.release()
    this.shown.previews.evict(id)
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
    const painted =
      lower.painted && top.painted
        ? unionRect(lower.painted, top.painted)
        : (lower.painted ?? top.painted)
    const { old } = doc.replaceRaster(lower.id, result, { painted })
    doc.updateLayer(lower.id, { opacity: 1 })
    const { change, removed } = doc.removeLayer(top.id)
    doc.setActive(lower.id)
    old.release()
    removed.raster.release()
    this.shown.previews.evict(top.id)
    this.renderer.invalidate()
    this.clearHistory()
    this.emitDocument(change)
    this.emitSession('active-layer')
  }

  // Changes the resolution or the color behind the layers, as one undo step. Returns
  // false if both already have these values.
  changeProperties(next: Properties): boolean {
    this.allow('structural')
    const document = this.shown
    const { dpi, background } = document.content.meta
    const change = document.content.updateMeta(next)
    if (!change) return false
    const before: Properties = {}
    const after: Properties = {}
    if (change.keys.includes('dpi')) {
      before.dpi = dpi
      after.dpi = next.dpi
    }
    if (change.keys.includes('background')) {
      before.background = background
      after.background = next.background
    }
    document.history.add({ kind: 'properties', before, after })
    this.showProperties(document, change)
    return true
  }
  private showProperties(
    document: EngineDocument,
    change: ReturnType<DocumentState['updateMeta']>,
  ) {
    if (change?.keys.includes('background')) this.renderer.backgroundChanged()
    if (change) this.announceStep(document, change)
  }

  // What changing the canvas to these bounds would need. They are the new canvas in
  // pixels of the present one.
  estimateBounds(bounds: Rect): CapacityEstimate {
    return this.rasters.estimate(this.boundsRequest(bounds, true))
  }

  // Resizes or crops all layers as one undo step, or changes nothing. Returns false for
  // the present canvas.
  changeBounds(bounds: Rect, action: BoundsAction): boolean {
    this.allow('structural')
    const { content, history } = this.shown
    assertBounds(content.meta, bounds)
    if (isSameCanvas(content.meta, bounds)) return false
    const to = { width: bounds.width, height: bounds.height }
    this.exchangeCanvas(this.boundsRequest(bounds, true), bounds, (wayBack) =>
      history.add({ kind: 'bounds', action, to, ...wayBack }),
    )
    return true
  }

  // A new step is only accepted together with its undo. Undo and redo were accepted
  // already, so they are only checked for themselves.
  private boundsRequest(bounds: Rect, withUndo = false): BoundsRequest {
    const { meta, layers } = this.document
    const next = { width: bounds.width, height: bounds.height }
    const moved = layers.map(({ painted }) => ({
      painted: movedArea(painted, meta, bounds),
    }))
    return {
      kind: 'bounds',
      layers: layers.length,
      current: { width: meta.width, height: meta.height },
      next,
      cut: cutBytes(layers, meta, bounds),
      ...(withUndo && {
        cutBack: cutBytes(moved, next, reversed(meta, bounds)),
      }),
      otherDisplay: this.largestDisplay(this.shown),
    }
  }

  // Nothing here waits, so no save, preview or input can see a half-changed document.
  // `record` stores the step with the way back.
  private exchangeCanvas(
    request: BoundsRequest,
    bounds: Rect,
    record: (wayBack: Pick<BoundsStep, 'bounds' | 'cut' | 'painted'>) => void,
    returning?: BoundsStep,
  ) {
    this.lastPeak = this.rasters.check(request).peak
    const document = this.shown
    const { content } = document
    const painted = new Map(content.layers.map((l) => [l.id, l.painted]))
    const back = reversed(content.meta, bounds)
    const prepared = prepareBounds(
      this.rasters,
      this.renderer,
      content,
      bounds,
      returning,
    )
    commitBounds(this.renderer, content, prepared, () =>
      record({ bounds: back, cut: prepared.cut, painted }),
    )
    this.reserveDisplay()
    this.announceStep(document, { kind: 'bounds', bounds })
  }
  private repeatBounds(
    step: BoundsStep,
    confirm: (reverse: BoundsStep) => void,
  ) {
    this.exchangeCanvas(
      this.boundsRequest(step.bounds),
      step.bounds,
      (wayBack) => confirm({ ...step, ...wayBack }),
      step,
    )
  }

  // The change is already complete, so a listener that fails must not make it look
  // failed, or keep the others from hearing of it.
  private announceStep(document: EngineDocument, change: DocumentChange) {
    for (const tell of [
      () => this.emitDocument(change, document),
      () => this.emitSession('history', document),
    ])
      try {
        tell()
      } catch (error) {
        console.error(error)
      }
  }

  setRasterBrush(brush: RasterBrush | null) {
    if (this.rasterBrush === brush) return
    this.rasterBrush = brush
    this.emitSession('brush-mode')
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
      document: this.shown,
      layerId: layer.id,
      before: encodeLayer(layer.raster),
      settings,
      last: point,
      region: null,
      paintedBefore: layer.painted,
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
    if (!stroke) return
    this.activeStroke = null
    this.setState('idle')
    // A stroke beside the canvas leaves no undo step and nothing to save.
    if (stroke.region) {
      const { document } = stroke
      const layer = document.content.layers.find(
        (l) => l.id === stroke.layerId,
      )!
      document.history.add({
        kind: 'stroke',
        layerId: layer.id,
        before: stroke.before,
        after: encodeLayer(layer.raster),
        region: stroke.region,
        paintedBefore: stroke.paintedBefore,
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
    const doc = stroke.document.content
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
          // The layer may hold a partial write, and nobody knows where.
          doc.markPixels(layer.id, this.wholeCanvas())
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
    const { document } = stroke
    let restored = false
    let failed = false
    try {
      restored = await this.restore(
        document,
        stroke.layerId,
        stroke.before,
        () => stroke.paintedBefore,
      )
    } catch {
      failed = true
    }
    if (restored) return this.onNotice?.(STROKE_UNDONE_MESSAGE)
    if (document.closed) return
    // Saving the damaged layer would overwrite the last good copy, so autosave pauses.
    document.markSuspect()
    this.emitSession('integrity', document)
    if (failed) this.onNotice?.(STROKE_NOT_UNDONE_MESSAGE)
  }

  // Puts earlier pixels back on a layer. They are drawn into a new raster first,
  // so a failure leaves the layer as it was. Returns false when a newer operation
  // took over. `painted` gives the painted area that belongs to these pixels.
  private async restore(
    document: EngineDocument,
    layerId: string,
    png: string,
    painted: (present: Rect | null) => Rect | null,
  ): Promise<boolean> {
    const doc = document.content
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
    if (this.isStale(generation) || document.closed) return false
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
    const layer = doc.layers.find((l) => l.id === layerId)!
    const { old } = doc.replaceRaster(layerId, temp, {
      restore: true,
      painted: painted(layer.painted),
    })
    old.release()
    this.setState('idle')
    this.renderer.invalidate()
    return true
  }

  async undo() {
    if (!this.allow('undo')) return
    const document = this.shown
    const { history } = document
    const step = history.nextUndo()
    if (!step) return
    if (step.kind === 'properties') {
      const change = document.content.updateMeta(step.before)
      history.confirmUndo()
      return this.showProperties(document, change)
    }
    if (step.kind === 'bounds')
      return this.repeatBounds(step, (reverse) => history.confirmUndo(reverse))
    const { layerId, before, paintedBefore } = step
    if (!(await this.restore(document, layerId, before, () => paintedBefore)))
      return
    history.confirmUndo()
    this.emitRestored(document, layerId)
  }

  async redo() {
    if (!this.allow('undo')) return
    const document = this.shown
    const { history } = document
    const step = history.nextRedo()
    if (!step) return
    if (step.kind === 'properties') {
      const change = document.content.updateMeta(step.after)
      history.confirmRedo()
      return this.showProperties(document, change)
    }
    if (step.kind === 'bounds')
      return this.repeatBounds(step, (reverse) => history.confirmRedo(reverse))
    const { layerId, after, region } = step
    const painted = (present: Rect | null) => unionRect(present, region)
    if (!(await this.restore(document, layerId, after, painted))) return
    history.confirmRedo()
    this.emitRestored(document, layerId)
  }

  private emitRestored(document: EngineDocument, layerId: string) {
    this.emitDocument(
      { kind: 'pixels', layerId, rect: this.wholeCanvas() },
      document,
    )
    this.emitSession('history', document)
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
    for (const document of this.held) document.release()
    this.held.clear()
    this.active = null
    this.setState('disposed')
    this.onDocumentChange = null
    this.onSessionChange = null
    this.onNotice = null
    this.onMemoryChange = null
  }
}
