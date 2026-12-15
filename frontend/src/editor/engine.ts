import type { DrawingDocument, LayerInfo, SavedLayer } from './model'
import { MAX_LAYERS } from './model'
import type { RasterBrush } from './wasm-brush'

type RasterLayer = LayerInfo & { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
type BrushSettings = { color: string; size: number; opacity: number; stabilize: number; eraser: boolean }
type Sample = { x: number; y: number; pressure: number }
type HistoryEntry = { layerId: string; before: string; after: string }

function makeRaster(width: number, height: number): Pick<RasterLayer, 'canvas' | 'ctx'> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: false })
  if (!ctx) throw new Error('Canvas 2D is not supported')
  return { canvas, ctx }
}

async function drawPNG(layer: RasterLayer, url: string) {
  layer.ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
  if (!url) return
  const image = new Image()
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('Could not decode a raster layer'))
    image.src = url
  })
  layer.ctx.drawImage(image, 0, 0)
}

export class DrawingEngine {
  private readonly viewer: HTMLCanvasElement
  private readonly display: CanvasRenderingContext2D
  private layers: RasterLayer[] = []
  private activeId = ''
  private activeStroke: { layerId: string; before: string; settings: BrushSettings; last: Sample } | null = null
  private history: HistoryEntry[] = []
  private future: HistoryEntry[] = []
  private frame = 0
  private busy = false
  private rasterBrush: RasterBrush | null = null
  onChange: (() => void) | null = null
  width = 1280
  height = 800

  constructor(viewer: HTMLCanvasElement) {
    this.viewer = viewer
    const ctx = viewer.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D not available')
    this.display = ctx
  }

  setRasterBrush(brush: RasterBrush | null) {
    this.rasterBrush = brush
  }

  async open(doc: DrawingDocument) {
    this.activeStroke = null
    this.history = []
    this.future = []
    this.width = doc.width
    this.height = doc.height
    this.viewer.width = doc.width
    this.viewer.height = doc.height
    this.layers = []
    for (const saved of doc.layers) {
      const raster = makeRaster(doc.width, doc.height)
      const layer: RasterLayer = { ...saved, ...raster }
      await drawPNG(layer, saved.png)
      this.layers.push(layer)
    }
    this.activeId = this.layers[this.layers.length - 1].id
    this.paint()
  }

  list(): LayerInfo[] {
    return this.layers.map(({ id, name, visible, opacity }) => ({ id, name, visible, opacity }))
  }
  activeLayerId() { return this.activeId }
  canUndo() { return this.history.length > 0 }
  canRedo() { return this.future.length > 0 }
  setActive(id: string) {
    if (this.layers.some(l => l.id === id)) this.activeId = id
  }
  addLayer() {
    if (this.layers.length >= MAX_LAYERS) throw new Error('Maximum 40 layers in this starter')
    const raster = makeRaster(this.width, this.height)
    const layer: RasterLayer = { ...raster, id: crypto.randomUUID(), name: `Layer ${this.layers.length + 1}`, visible: true, opacity: 1 }
    const i = this.layers.findIndex(l => l.id === this.activeId)
    this.layers.splice(i + 1, 0, layer)
    this.activeId = layer.id
    this.changed()
  }
  removeLayer(id: string) {
    if (this.layers.length === 1) throw new Error('The document must contain at least one layer')
    this.layers = this.layers.filter(l => l.id !== id)
    this.activeId = this.layers[this.layers.length - 1].id
    this.history = []
    this.future = []
    this.changed()
  }
  setVisibility(id: string, visible: boolean) {
    const layer = this.layers.find(l => l.id === id)
    if (layer) { layer.visible = visible; this.changed() }
  }
  setOpacity(id: string, opacity: number) {
    const layer = this.layers.find(l => l.id === id)
    if (layer) { layer.opacity = Math.min(1, Math.max(0, opacity)); this.changed() }
  }
  rename(id: string, name: string) {
    const layer = this.layers.find(l => l.id === id)
    if (layer) { layer.name = name.slice(0, 100) || 'Layer'; this.changed() }
  }

  begin(event: PointerEvent, settings: BrushSettings): boolean {
    if (this.busy || this.activeStroke || (event.pointerType === 'mouse' && event.button !== 0)) return false
    const layer = this.layers.find(l => l.id === this.activeId)
    if (!layer || !layer.visible) return false
    const point = this.sample(event)
    this.activeStroke = { layerId: layer.id, before: layer.canvas.toDataURL('image/png'), settings, last: point }
    this.drawSegment(layer, point, point, settings)
    this.schedulePaint()
    return true
  }

  move(event: PointerEvent) {
    const stroke = this.activeStroke
    if (!stroke) return
    const layer = this.layers.find(l => l.id === stroke.layerId)
    if (!layer) return
    const samples = event.getCoalescedEvents?.() ?? []
    for (const item of samples.length ? samples : [event]) {
      const point = this.sample(item)
      const alpha = 1 - stroke.settings.stabilize / 115
      const smooth: Sample = {
        x: stroke.last.x + (point.x - stroke.last.x) * alpha,
        y: stroke.last.y + (point.y - stroke.last.y) * alpha,
        pressure: point.pressure,
      }
      const from = stroke.last
      const length = Math.hypot(smooth.x - from.x, smooth.y - from.y)
      const spacing = Math.max(1, stroke.settings.size * 0.18)
      const steps = Math.max(1, Math.ceil(length / spacing))
      if (this.rasterBrush) {
        this.drawSegment(layer, from, smooth, stroke.settings)
      } else {
        for (let i = 1; i <= steps; i++) {
          const t = i / steps
          this.stamp(layer, {
            x: from.x + (smooth.x - from.x) * t,
            y: from.y + (smooth.y - from.y) * t,
            pressure: from.pressure + (smooth.pressure - from.pressure) * t,
          }, stroke.settings)
        }
      }
      stroke.last = smooth
    }
    this.schedulePaint()
  }

  end() {
    const stroke = this.activeStroke
    if (!stroke) return
    const layer = this.layers.find(l => l.id === stroke.layerId)
    if (layer) {
      this.history.push({ layerId: layer.id, before: stroke.before, after: layer.canvas.toDataURL('image/png') })
      if (this.history.length > 12) this.history.shift() // Small prototype-only history cap.
      this.future = []
    }
    this.activeStroke = null
    this.changed()
  }

  async undo() {
    if (this.busy || this.activeStroke) return
    const entry = this.history.pop()
    if (!entry) return
    const layer = this.layers.find(l => l.id === entry.layerId)
    if (!layer) return
    this.busy = true
    try {
      await drawPNG(layer, entry.before)
      this.future.push(entry)
      this.changed()
    } finally { this.busy = false }
  }
  async redo() {
    if (this.busy || this.activeStroke) return
    const entry = this.future.pop()
    if (!entry) return
    const layer = this.layers.find(l => l.id === entry.layerId)
    if (!layer) return
    this.busy = true
    try {
      await drawPNG(layer, entry.after)
      this.history.push(entry)
      this.changed()
    } finally { this.busy = false }
  }

  serialize(meta: Pick<DrawingDocument, 'id' | 'cloudId' | 'title'>): DrawingDocument {
    if (this.activeStroke) throw new Error('Finish the stroke before saving')
    return {
      version: 1, ...meta, width: this.width, height: this.height,
      layers: this.layers.map(({ id, name, visible, opacity, canvas }): SavedLayer => ({
        id, name, visible, opacity, png: canvas.toDataURL('image/png'),
      })),
    }
  }

  exportDataURL() {
    const canvas = makeRaster(this.width, this.height)
    canvas.ctx.fillStyle = '#ffffff'
    canvas.ctx.fillRect(0, 0, this.width, this.height)
    this.composite(canvas.ctx)
    return canvas.canvas.toDataURL('image/png')
  }

  private sample(event: PointerEvent): Sample {
    const rect = this.viewer.getBoundingClientRect()
    return {
      x: (event.clientX - rect.left) * this.width / rect.width,
      y: (event.clientY - rect.top) * this.height / rect.height,
      pressure: event.pointerType === 'pen' ? Math.max(0.08, event.pressure) : 0.75,
    }
  }
  private drawSegment(layer: RasterLayer, from: Sample, to: Sample, brush: BrushSettings) {
    if (this.rasterBrush) {
      this.rasterBrush.paint(layer.ctx, from, to, brush)
    } else {
      this.stamp(layer, to, brush)
    }
  }

  private stamp(layer: RasterLayer, point: Sample, brush: BrushSettings) {
    const ctx = layer.ctx
    const size = Math.max(1, brush.size * (0.18 + 0.82 * Math.pow(point.pressure, 0.75)))
    ctx.save()
    ctx.globalCompositeOperation = brush.eraser ? 'destination-out' : 'source-over'
    ctx.globalAlpha = brush.opacity / 100
    ctx.fillStyle = brush.eraser ? '#000000' : brush.color
    ctx.beginPath()
    ctx.arc(point.x, point.y, size / 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
  private composite(ctx: CanvasRenderingContext2D) {
    for (const layer of this.layers) {
      if (!layer.visible) continue
      ctx.save()
      ctx.globalAlpha = layer.opacity
      ctx.drawImage(layer.canvas, 0, 0)
      ctx.restore()
    }
  }
  private paint() {
    this.display.clearRect(0, 0, this.width, this.height)
    this.display.fillStyle = '#ffffff'
    this.display.fillRect(0, 0, this.width, this.height)
    this.composite(this.display)
  }
  private schedulePaint() {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.paint() })
  }
  private changed() {
    this.schedulePaint()
    this.onChange?.()
  }
}
