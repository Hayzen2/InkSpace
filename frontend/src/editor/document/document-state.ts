import { clipRect, unionRect, type Rect, type Size } from '../geometry'
import {
  BLEND_MODES,
  MAX_DIMENSION,
  MAX_LAYERS,
  type BlendMode,
  type LayerInfo,
  type LayerProps,
} from './drawing-document'
import type { RasterFactory, RasterSurface } from '../raster/raster-factory'

export type Background = 'transparent' | `#${string}`

export interface DocumentMeta {
  readonly id: string
  readonly cloudId?: string
  readonly title: string
  readonly width: number
  readonly height: number
  readonly dpi: number
  readonly background: Background
}

export interface Layer extends Readonly<LayerProps> {
  readonly id: string
  readonly raster: RasterSurface
  // Increases when the layer looks different, so cached previews can refresh.
  readonly version: number
  // Outside this area the layer is certainly transparent. It can be larger than what was
  // painted, but never smaller: a change of the canvas keeps no pixels outside it.
  readonly painted: Rect | null
}

export type NewLayer = {
  id: string
  props: LayerProps
  raster: RasterSurface
  // The whole canvas if it is left out, which is always safe.
  painted?: Rect | null
}

export type DocumentChange =
  | { kind: 'pixels'; layerId: string; rect: Rect }
  | { kind: 'layer'; layerId: string; keys: (keyof LayerProps)[] }
  | { kind: 'structure' }
  | { kind: 'meta'; keys: MetaKey[] }
  // The canvas became this rectangle of the earlier one.
  | { kind: 'bounds'; bounds: Rect }

type MetaKey = 'title' | 'cloudId' | 'dpi' | 'background'
export interface MetaPatch {
  title?: string
  cloudId?: string | null
  dpi?: number
  background?: Background
}

export class InvariantError extends Error {
  constructor(readonly breaches: string[]) {
    super(`Document invariants broken: ${breaches.join('; ')}`)
    this.name = 'InvariantError'
  }
}

type MutableLayer = { -readonly [K in keyof Layer]: Layer[K] }

const PROP_KEYS: (keyof LayerProps)[] = [
  'name',
  'visible',
  'opacity',
  'locked',
  'blend',
]
const VISUAL_KEYS = new Set<keyof LayerProps>(['visible', 'opacity', 'blend'])
const NAME_LIMIT = 100

const wholeCanvas = ({ width, height }: Size): Rect => ({
  x: 0,
  y: 0,
  width,
  height,
})

function cleanName(name: string) {
  return name.trim().slice(0, NAME_LIMIT).trim() || 'Layer'
}

function validBackground(b: unknown): b is Background {
  return (
    b === 'transparent' || (typeof b === 'string' && /^#[0-9a-f]{6}$/i.test(b))
  )
}

// Any positive value, because files may hold more than a dialog accepts.
const validDpi = (dpi: unknown) => Number.isFinite(dpi) && (dpi as number) > 0

const INVALID_DPI = 'Invalid document resolution'
const INVALID_BACKGROUND = 'Invalid canvas background'

function assertValidMeta(meta: DocumentMeta) {
  const okSize = (n: number) =>
    Number.isInteger(n) && n >= 1 && n <= MAX_DIMENSION
  if (typeof meta.id !== 'string' || !meta.id)
    throw new Error('Invalid document id')
  if (typeof meta.title !== 'string') throw new Error('Invalid document title')
  if (!okSize(meta.width) || !okSize(meta.height))
    throw new Error('Canvas dimensions exceed the supported limit')
  if (!validDpi(meta.dpi)) throw new Error(INVALID_DPI)
  if (!validBackground(meta.background)) throw new Error(INVALID_BACKGROUND)
}

// The open document. Each method applies a whole change and describes it, or
// changes nothing. Layers own their rasters: a method that takes one out returns
// it, and the caller must release it.
export class DocumentState {
  private _meta: DocumentMeta
  // Index 0 is drawn first.
  private _layers: MutableLayer[]
  private activeId: string
  private _visualVersion = 0

  private constructor(meta: DocumentMeta, layers: MutableLayer[]) {
    this._meta = { ...meta }
    this._layers = layers
    this.activeId = layers[layers.length - 1].id
  }

  static fromLayers(meta: DocumentMeta, layers: NewLayer[]): DocumentState {
    assertValidMeta(meta)
    if (!layers.length || layers.length > MAX_LAYERS)
      throw new Error('Invalid layer count')
    if (new Set(layers.map((l) => l.id)).size !== layers.length)
      throw new Error('Duplicate layer identifiers')
    return new DocumentState(
      meta,
      layers.map((layer) => DocumentState.toLayer(meta, layer)),
    )
  }

  private static toLayer(meta: DocumentMeta, layer: NewLayer): MutableLayer {
    DocumentState.assertRasterFits(meta, layer.raster)
    return {
      id: layer.id,
      ...DocumentState.cleanProps(layer.props),
      raster: layer.raster,
      version: 0,
      painted: DocumentState.paintedArea(meta, layer.painted),
    }
  }

  private static paintedArea(meta: DocumentMeta, area?: Rect | null) {
    if (area === undefined) return wholeCanvas(meta)
    return area && clipRect(area, meta.width, meta.height)
  }

  private static assertRasterFits(meta: DocumentMeta, raster: RasterSurface) {
    if (raster.released) throw new Error('This raster was released')
    if (raster.width !== meta.width || raster.height !== meta.height)
      throw new Error('Raster size does not match the document')
  }

  private static cleanProps(p: LayerProps): LayerProps {
    const out = {
      name: 'Layer',
      visible: true,
      opacity: 1,
      locked: false,
      blend: 'source-over' as BlendMode,
    }
    DocumentState.applyProps(out, p)
    return out
  }

  // Validates every key before changing anything. Returns the keys whose value
  // changed.
  private static applyProps(target: LayerProps, patch: Partial<LayerProps>) {
    const next: Partial<LayerProps> = {}
    for (const [key, value] of Object.entries(patch)) {
      switch (key) {
        case 'name':
          if (typeof value !== 'string')
            throw new Error('A layer name must be text')
          next.name = cleanName(value)
          break
        case 'visible':
        case 'locked':
          if (typeof value !== 'boolean')
            throw new Error(`Invalid value for ${key}`)
          next[key] = value
          break
        case 'opacity':
          if (typeof value !== 'number' || !Number.isFinite(value))
            throw new Error('Opacity must be a finite number')
          next.opacity = Math.min(1, Math.max(0, value))
          break
        case 'blend':
          if (!BLEND_MODES.includes(value as BlendMode))
            throw new Error('Invalid blend mode')
          next.blend = value as BlendMode
          break
        default:
          throw new Error(`Unknown layer property ${key}`)
      }
    }
    const changed = PROP_KEYS.filter((k) => k in next && next[k] !== target[k])
    Object.assign(target, next)
    return changed
  }

  get meta(): DocumentMeta {
    return { ...this._meta }
  }
  get layers(): readonly Layer[] {
    return this._layers
  }
  get activeLayer(): Layer {
    return this.find(this.activeId)
  }
  // Increases when the composited picture may look different.
  get visualVersion(): number {
    return this._visualVersion
  }

  private find(id: string): MutableLayer {
    const layer = this._layers.find((l) => l.id === id)
    if (!layer) throw new Error('Unknown layer')
    return layer
  }

  setActive(id: string): boolean {
    if (!this._layers.some((l) => l.id === id)) return false
    this.activeId = id
    return true
  }

  updateLayer(id: string, patch: Partial<LayerProps>): DocumentChange | null {
    const layer = this.find(id)
    const keys = DocumentState.applyProps(layer, patch)
    if (!keys.length) return null
    if (keys.some((k) => VISUAL_KEYS.has(k))) {
      layer.version++
      this._visualVersion++
    }
    return { kind: 'layer', layerId: id, keys }
  }

  updateMeta(patch: MetaPatch): { kind: 'meta'; keys: MetaKey[] } | null {
    const next: MetaPatch = {}
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'title') {
        if (typeof value !== 'string') throw new Error('A title must be text')
        const title = value.trim()
        if (!title) throw new Error('A title cannot be empty')
        next.title = title
      } else if (key === 'cloudId') {
        if (value !== null && (typeof value !== 'string' || !value))
          throw new Error('Invalid cloud id')
        next.cloudId = value as string | null
      } else if (key === 'dpi') {
        if (!validDpi(value)) throw new Error(INVALID_DPI)
        next.dpi = value as number
      } else if (key === 'background') {
        if (!validBackground(value)) throw new Error(INVALID_BACKGROUND)
        next.background = value
      } else throw new Error(`Unknown document property ${key}`)
    }
    const keys: MetaKey[] = []
    const meta: { -readonly [K in keyof DocumentMeta]: DocumentMeta[K] } = {
      ...this._meta,
    }
    if (next.title !== undefined && next.title !== meta.title) {
      meta.title = next.title
      keys.push('title')
    }
    if ('cloudId' in next) {
      if (next.cloudId === null && 'cloudId' in meta) {
        delete meta.cloudId
        keys.push('cloudId')
      } else if (next.cloudId !== null && next.cloudId !== meta.cloudId) {
        meta.cloudId = next.cloudId
        keys.push('cloudId')
      }
    }
    if (next.dpi !== undefined && next.dpi !== meta.dpi) {
      meta.dpi = next.dpi
      keys.push('dpi')
    }
    // The same color can be written with other letters.
    if (
      next.background?.toLowerCase() !== meta.background.toLowerCase() &&
      next.background
    ) {
      meta.background = next.background
      keys.push('background')
      this._visualVersion++
    }
    if (!keys.length) return null
    this._meta = meta
    return { kind: 'meta', keys }
  }

  // The document continues as another project, without a link to the cloud copy.
  becomeCopy(id: string, title: string): DocumentChange {
    if (!id) throw new Error('Invalid document id')
    const meta: { -readonly [K in keyof DocumentMeta]: DocumentMeta[K] } = {
      ...this._meta,
      id,
      title,
    }
    delete meta.cloudId
    this._meta = meta
    return { kind: 'meta', keys: ['title', 'cloudId'] }
  }

  insertLayer(layer: NewLayer, index: number): DocumentChange {
    if (this._layers.length >= MAX_LAYERS) throw new Error('Maximum 40 layers')
    if (this._layers.some((l) => l.id === layer.id))
      throw new Error('Duplicate layer identifiers')
    if (!Number.isInteger(index) || index < 0 || index > this._layers.length)
      throw new Error('Invalid layer position')
    this._layers.splice(index, 0, DocumentState.toLayer(this._meta, layer))
    this._visualVersion++
    return { kind: 'structure' }
  }

  removeLayer(id: string): { change: DocumentChange; removed: Layer } {
    const index = this._layers.findIndex((l) => l.id === id)
    if (index < 0) throw new Error('Unknown layer')
    if (this._layers.length === 1)
      throw new Error('The document must contain at least one layer')
    const layer = this._layers[index]
    if (layer.locked) throw new Error('Unlock the layer before deleting it')
    this._layers.splice(index, 1)
    // The layer now at the same position becomes active, or the one below when
    // the top was removed.
    if (this.activeId === id)
      this.activeId = this._layers[Math.min(index, this._layers.length - 1)].id
    this._visualVersion++
    return { change: { kind: 'structure' }, removed: layer }
  }

  moveLayer(id: string, index: number): DocumentChange | null {
    const from = this._layers.findIndex((l) => l.id === id)
    if (from < 0) throw new Error('Unknown layer')
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this._layers.length ||
      index === from
    )
      return null
    this._layers.splice(index, 0, this._layers.splice(from, 1)[0])
    this._visualVersion++
    return { kind: 'structure' }
  }

  // A locked layer is refused, except to restore its earlier pixels: it may have
  // been locked since the stroke. Without a stated painted area the whole canvas counts.
  replaceRaster(
    id: string,
    raster: RasterSurface,
    options: { restore?: boolean; painted?: Rect | null } = {},
  ): { change: DocumentChange; old: RasterSurface } {
    const layer = this.find(id)
    if (layer.locked && !options.restore)
      throw new Error('Unlock the layer first')
    DocumentState.assertRasterFits(this._meta, raster)
    const old = layer.raster
    layer.raster = raster
    layer.painted = DocumentState.paintedArea(this._meta, options.painted)
    layer.version++
    this._visualVersion++
    return {
      change: {
        kind: 'pixels',
        layerId: id,
        rect: wholeCanvas(this._meta),
      },
      old,
    }
  }

  // Gives the canvas another size, with new rasters for all layers at once. Until the old
  // ones are released, `goBack` returns to them.
  replaceCanvas(
    { width, height }: Size,
    layers: ReadonlyMap<
      string,
      { raster: RasterSurface; painted: Rect | null }
    >,
  ): { old: RasterSurface[]; goBack: () => void } {
    const meta = { ...this._meta, width, height }
    assertValidMeta(meta)
    const next = this._layers.map(({ id }) => {
      const layer = layers.get(id)
      if (!layer) throw new Error('Unknown layer')
      DocumentState.assertRasterFits(meta, layer.raster)
      return {
        raster: layer.raster,
        painted: DocumentState.paintedArea(meta, layer.painted),
      }
    })
    const earlier = {
      meta: this._meta,
      visualVersion: this._visualVersion,
      layers: this._layers.map((layer) => ({ ...layer })),
    }
    this._meta = meta
    this._layers.forEach((layer, i) => {
      Object.assign(layer, next[i])
      layer.version++
    })
    this._visualVersion++
    return {
      old: earlier.layers.map(({ raster }) => raster),
      goBack: () => {
        this._meta = earlier.meta
        this._visualVersion = earlier.visualVersion
        this._layers.forEach((layer, i) =>
          Object.assign(layer, earlier.layers[i]),
        )
      },
    }
  }

  // Lock and visibility are not checked, because a stroke keeps painting the
  // layer it started on.
  markPixels(id: string, rect: Rect): DocumentChange | null {
    const layer = this.find(id)
    const clipped = clipRect(rect, this._meta.width, this._meta.height)
    if (!clipped) return null
    layer.painted = unionRect(layer.painted, clipped)
    layer.version++
    this._visualVersion++
    return { kind: 'pixels', layerId: id, rect: clipped }
  }

  info(): LayerInfo[] {
    return this._layers.map((l) => ({
      id: l.id,
      name: l.name,
      visible: l.visible,
      opacity: l.opacity,
      locked: l.locked,
      blend: l.blend,
    }))
  }

  checkInvariants(factory?: RasterFactory): void {
    const breaches: string[] = []
    const layers = this._layers
    if (layers.length < 1 || layers.length > MAX_LAYERS)
      breaches.push(`layer count ${layers.length}`)
    const ids = new Set<string>()
    for (const l of layers) {
      if (typeof l.id !== 'string' || !l.id) breaches.push('empty layer id')
      if (ids.has(l.id)) breaches.push(`duplicate layer id ${l.id}`)
      ids.add(l.id)
      if (l.raster.released) breaches.push(`layer ${l.id} raster released`)
      else if (
        l.raster.width !== this._meta.width ||
        l.raster.height !== this._meta.height
      )
        breaches.push(`layer ${l.id} raster size`)
      const inside =
        l.painted && clipRect(l.painted, this._meta.width, this._meta.height)
      if (
        l.painted &&
        (inside?.width !== l.painted.width ||
          inside.height !== l.painted.height)
      )
        breaches.push(`layer ${l.id} painted area`)
      if (!(Number.isFinite(l.opacity) && l.opacity >= 0 && l.opacity <= 1))
        breaches.push(`layer ${l.id} opacity ${l.opacity}`)
      if (typeof l.visible !== 'boolean' || typeof l.locked !== 'boolean')
        breaches.push(`layer ${l.id} flags`)
      if (!BLEND_MODES.includes(l.blend)) breaches.push(`layer ${l.id} blend`)
    }
    if (!ids.has(this.activeId)) breaches.push('active layer missing')
    try {
      assertValidMeta(this._meta)
    } catch (e) {
      breaches.push((e as Error).message)
    }
    if (factory && factory.live < layers.length)
      breaches.push(
        `factory counts ${factory.live} rasters for ${layers.length} layers`,
      )
    if (breaches.length) throw new InvariantError(breaches)
  }
}
