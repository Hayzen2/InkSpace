import type { DrawingDocument, LayerInfo, SavedLayer } from './model'
import { MAX_LAYERS, validateDocument } from './model'
import type { RasterBrush } from './wasm-brush'
import { withDensity } from './png'

type RasterLayer = LayerInfo & {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}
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
type HistoryEntry = { layerId: string; before: string; after: string }

function makeRaster(
  width: number,
  height: number,
): Pick<RasterLayer, 'canvas' | 'ctx'> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: false })
  if (!ctx) throw new Error('Canvas 2D is not supported')
  return { canvas, ctx }
}

// The same immutable snapshot can back a history entry and multiple local saves.
const snapshots = new WeakMap<HTMLCanvasElement, string>()
function snapshot(canvas: HTMLCanvasElement) {
  const existing = snapshots.get(canvas)
  if (existing !== undefined) return existing
  const png = canvas.toDataURL('image/png')
  snapshots.set(canvas, png)
  return png
}
async function drawPNG(layer: RasterLayer, url: string) {
  const { canvas, ctx } = layer
  if (!url) {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    snapshots.set(canvas, '')
    return
  }
  const image = new Image()
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('Could not decode a raster layer'))
    image.src = url
  })
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0)
  // Cropped or expanded documents must serialize at the new dimensions.
  if (image.width === canvas.width && image.height === canvas.height)
    snapshots.set(canvas, url)
  else snapshots.delete(canvas)
}

export class DrawingEngine {
  private readonly viewer: HTMLCanvasElement
  private readonly display: CanvasRenderingContext2D
  private layers: RasterLayer[] = []
  private activeId = ''
  private activeStroke: {
    layerId: string
    before: string
    settings: BrushSettings
    last: Sample
  } | null = null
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

  private background = '#ffffff'
  private dpi = 96
  async open(doc: DrawingDocument) {
    validateDocument(doc)
    const next: RasterLayer[] = []
    for (const { png, ...saved } of doc.layers) {
      const layer = { ...saved, ...makeRaster(doc.width, doc.height) }
      await drawPNG(layer, png)
      next.push(layer)
    }
    this.activeStroke = null
    this.history = []
    this.future = []
    this.width = doc.width
    this.height = doc.height
    this.background = doc.background ?? '#ffffff'
    this.dpi = doc.dpi ?? 96
    this.viewer.classList.toggle(
      'alpha-grid',
      this.background === 'transparent',
    )
    this.viewer.width = doc.width
    this.viewer.height = doc.height
    this.layers = next
    this.activeId = this.layers[this.layers.length - 1].id
    this.paint()
  }

  list(): LayerInfo[] {
    return this.layers.map(({ id, name, visible, opacity, locked, blend }) => ({
      id,
      name,
      visible,
      opacity,
      locked,
      blend,
    }))
  }
  preview(id?: string, width = 360) {
    const target = makeRaster(
      width,
      Math.max(1, Math.round(width * Math.min(2, this.height / this.width))),
    )
    if (!id && this.background !== 'transparent') {
      target.ctx.fillStyle = this.background
      target.ctx.fillRect(0, 0, width, target.canvas.height)
    }
    target.ctx.scale(width / this.width, target.canvas.height / this.height)
    if (id) {
      const layer = this.layers.find((l) => l.id === id)
      if (layer) target.ctx.drawImage(layer.canvas, 0, 0)
    } else this.composite(target.ctx)
    return target.canvas.toDataURL(
      id || this.background === 'transparent' ? 'image/png' : 'image/jpeg',
      0.82,
    )
  }
  strokes() {
    return this.history.map(
      (h) => this.layers.find((l) => l.id === h.layerId)?.name,
    )
  }
  edit(options: Pick<LayerInfo, 'locked' | 'blend'>) {
    Object.assign(
      this.layers.find((l) => l.id === this.activeId)!,
      options,
    )
    this.changed()
  }
  reorder(index: number) {
    const i = this.layers.findIndex((l) => l.id === this.activeId)
    if (index < 0 || index >= this.layers.length) return
    this.layers.splice(index, 0, this.layers.splice(i, 1)[0])
    this.changed()
  }
  duplicate() {
    const source = this.layers.find((l) => l.id === this.activeId)!
    this.addLayer()
    const layer = this.layers.find((l) => l.id === this.activeId)!
    layer.ctx.drawImage(source.canvas, 0, 0)
    snapshots.set(layer.canvas, snapshot(source.canvas))
    Object.assign(layer, {
      name: source.name + ' copy',
      blend: source.blend,
      opacity: source.opacity,
    })
    this.changed()
  }
  merge() {
    const i = this.layers.findIndex((l) => l.id === this.activeId)
    const top = this.layers[i],
      lower = this.layers[i - 1]
    if (
      !lower ||
      lower.locked ||
      top.locked ||
      !top.visible ||
      !lower.visible ||
      [lower, top].some((l) => l.blend && l.blend !== 'source-over')
    )
      throw new Error('Merge requires two visible, unlocked Normal layers')
    const raster = makeRaster(this.width, this.height)
    for (const l of [lower, top]) {
      raster.ctx.globalAlpha = l.opacity
      raster.ctx.drawImage(l.canvas, 0, 0)
    }
    raster.ctx.globalAlpha = 1
    Object.assign(lower, raster, { opacity: 1 })
    this.removeLayer(top.id)
    this.activeId = lower.id
    this.changed()
  }
  pick(event: PointerEvent) {
    this.paint()
    const { x, y } = this.sample(event)
    return (
      '#' +
      Array.from(this.display.getImageData(x, y, 1, 1).data.slice(0, 3), (v) =>
        v.toString(16).padStart(2, '0'),
      ).join('')
    )
  }
  activeLayerId() {
    return this.activeId
  }
  canUndo() {
    return this.history.length > 0
  }
  canRedo() {
    return this.future.length > 0
  }
  setActive(id: string) {
    if (this.layers.some((l) => l.id === id)) this.activeId = id
  }
  addLayer() {
    if (this.layers.length >= MAX_LAYERS)
      throw new Error('Maximum 40 layers in this starter')
    const raster = makeRaster(this.width, this.height)
    const layer: RasterLayer = {
      ...raster,
      id: crypto.randomUUID(),
      name: `Layer ${this.layers.length + 1}`,
      visible: true,
      opacity: 1,
    }
    const i = this.layers.findIndex((l) => l.id === this.activeId)
    this.layers.splice(i + 1, 0, layer)
    this.activeId = layer.id
    this.changed()
  }
  removeLayer(id: string) {
    if (this.layers.length === 1)
      throw new Error('The document must contain at least one layer')
    this.layers = this.layers.filter((l) => l.id !== id)
    this.activeId = this.layers[this.layers.length - 1].id
    this.history = []
    this.future = []
    this.changed()
  }
  setVisibility(id: string, visible: boolean) {
    const layer = this.layers.find((l) => l.id === id)
    if (layer) {
      layer.visible = visible
      this.changed()
    }
  }
  setOpacity(id: string, opacity: number) {
    const layer = this.layers.find((l) => l.id === id)
    if (layer) {
      layer.opacity = Math.min(1, Math.max(0, opacity))
      this.changed()
    }
  }
  rename(id: string, name: string) {
    const layer = this.layers.find((l) => l.id === id)
    if (layer) {
      layer.name = name.slice(0, 100) || 'Layer'
      this.changed()
    }
  }

  begin(event: PointerEvent, settings: BrushSettings): boolean {
    if (
      this.busy ||
      this.activeStroke ||
      (event.pointerType === 'mouse' && event.button !== 0)
    )
      return false
    const layer = this.layers.find((l) => l.id === this.activeId)
    if (!layer || !layer.visible || layer.locked) return false
    const point = this.sample(event, settings)
    this.activeStroke = {
      layerId: layer.id,
      before: snapshot(layer.canvas),
      settings,
      last: point,
    }
    snapshots.delete(layer.canvas)
    this.drawSegment(layer, point, point, settings)
    this.schedulePaint()
    return true
  }

  move(event: PointerEvent) {
    const stroke = this.activeStroke
    if (!stroke) return
    const layer = this.layers.find((l) => l.id === stroke.layerId)
    if (!layer) return
    const samples = event.getCoalescedEvents?.() ?? []
    for (const item of samples.length ? samples : [event]) {
      const point = this.sample(item, stroke.settings)
      const alpha = 1 - stroke.settings.stabilize / 115
      const smooth: Sample = {
        x: stroke.last.x + (point.x - stroke.last.x) * alpha,
        y: stroke.last.y + (point.y - stroke.last.y) * alpha,
        pressure: point.pressure,
      }
      const from = stroke.last
      const length = Math.hypot(smooth.x - from.x, smooth.y - from.y)
      const spacing = Math.max(
        1,
        (stroke.settings.size * stroke.settings.spacing) / 100,
      )
      const steps = Math.max(1, Math.ceil(length / spacing))
      if (
        this.rasterBrush &&
        stroke.settings.hardness === 100 &&
        stroke.settings.spacing === 18
      ) {
        this.drawSegment(layer, from, smooth, stroke.settings)
      } else {
        for (let i = 1; i <= steps; i++) {
          const t = i / steps
          this.stamp(
            layer,
            {
              x: from.x + (smooth.x - from.x) * t,
              y: from.y + (smooth.y - from.y) * t,
              pressure: from.pressure + (smooth.pressure - from.pressure) * t,
            },
            stroke.settings,
          )
        }
      }
      stroke.last = smooth
    }
    this.schedulePaint()
  }

  end() {
    const stroke = this.activeStroke
    if (!stroke) return
    const layer = this.layers.find((l) => l.id === stroke.layerId)
    if (layer) {
      this.history.push({
        layerId: layer.id,
        before: stroke.before,
        after: snapshot(layer.canvas),
      })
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
    const layer = this.layers.find((l) => l.id === entry.layerId)
    if (!layer) return
    this.busy = true
    try {
      await drawPNG(layer, entry.before)
      this.future.push(entry)
      this.changed()
    } finally {
      this.busy = false
    }
  }
  async redo() {
    if (this.busy || this.activeStroke) return
    const entry = this.future.pop()
    if (!entry) return
    const layer = this.layers.find((l) => l.id === entry.layerId)
    if (!layer) return
    this.busy = true
    try {
      await drawPNG(layer, entry.after)
      this.history.push(entry)
      this.changed()
    } finally {
      this.busy = false
    }
  }

  serialize(
    meta: Pick<DrawingDocument, 'id' | 'cloudId' | 'title'>,
  ): DrawingDocument {
    if (this.activeStroke || this.busy)
      throw new Error('Finish the edit before saving')
    return {
      version: 1,
      ...meta,
      width: this.width,
      height: this.height,
      background: this.background,
      dpi: this.dpi,
      layers: this.layers.map(
        ({
          id,
          name,
          visible,
          opacity,
          canvas,
          locked,
          blend,
        }): SavedLayer => ({
          id,
          name,
          visible,
          opacity,
          locked,
          blend,
          png: snapshot(canvas),
        }),
      ),
    }
  }

  async exportPNG() {
    const canvas = makeRaster(this.width, this.height)
    this.render(canvas.ctx)
    const dpi = this.dpi
    const file = await new Promise<Blob>((resolve, reject) =>
      canvas.canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(Error('Could not encode PNG')),
        'image/png',
      ),
    )
    return withDensity(file, dpi)
  }

  private sample(event: PointerEvent, settings?: BrushSettings): Sample {
    const rect = this.viewer.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * this.width) / rect.width,
      y: ((event.clientY - rect.top) * this.height) / rect.height,
      pressure:
        settings && !settings.pressure
          ? 1
          : event.pointerType === 'pen'
            ? Math.max(0.08, event.pressure ** (settings?.curve ?? 1))
            : 0.75,
    }
  }
  private drawSegment(
    layer: RasterLayer,
    from: Sample,
    to: Sample,
    brush: BrushSettings,
  ) {
    if (this.rasterBrush && brush.hardness === 100 && brush.spacing === 18) {
      this.rasterBrush.paint(layer.ctx, from, to, brush)
    } else {
      this.stamp(layer, to, brush)
    }
  }

  private stamp(layer: RasterLayer, point: Sample, brush: BrushSettings) {
    const ctx = layer.ctx
    const size = Math.max(
      1,
      brush.size * (0.18 + 0.82 * Math.pow(point.pressure, 0.75)),
    )
    ctx.save()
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
  private composite(ctx: CanvasRenderingContext2D) {
    for (const layer of this.layers) {
      if (!layer.visible) continue
      ctx.save()
      ctx.globalAlpha = layer.opacity
      ctx.globalCompositeOperation = layer.blend ?? 'source-over'
      ctx.drawImage(layer.canvas, 0, 0)
      ctx.restore()
    }
  }
  private render(ctx: CanvasRenderingContext2D) {
    ctx.clearRect(0, 0, this.width, this.height)
    if (this.background !== 'transparent') {
      ctx.fillStyle = this.background
      ctx.fillRect(0, 0, this.width, this.height)
    }
    this.composite(ctx)
  }
  private paint() {
    this.render(this.display)
  }
  private schedulePaint() {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.paint()
    })
  }
  private changed() {
    this.schedulePaint()
    this.onChange?.()
  }
}
