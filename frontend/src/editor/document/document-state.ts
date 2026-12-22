// The open document: metadata, the ordered layer list (index 0 is drawn
// first) and the active layer. Every change goes through a method that
// validates its input and either changes nothing (throwing or returning
// null) or applies the whole change and returns a description of it. The
// engine turns those descriptions into redraws and notifications.
//
// This module is synchronous and has no DOM access, so it can be tested in
// Node. Rasters are owned by their layers; methods that take a raster out of
// the document return it so the caller can release it.
import { clipRect, type Rect } from '../geometry'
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
  // Increases whenever the layer's pixels or the way it is composited
  // change, so cached previews know when to refresh.
  readonly version: number
}

export type NewLayer = { id: string; props: LayerProps; raster: RasterSurface }

export type DocumentChange =
  | { kind: 'pixels'; layerId: string; rect: Rect }
  | { kind: 'layer'; layerId: string; keys: (keyof LayerProps)[] }
  | { kind: 'structure' }
  | { kind: 'meta'; keys: ('title' | 'cloudId')[] }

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
// Properties that change how the picture looks; a name or lock change does not.
const VISUAL_KEYS = new Set<keyof LayerProps>(['visible', 'opacity', 'blend'])
const NAME_LIMIT = 100

function cleanName(name: string) {
  return name.trim().slice(0, NAME_LIMIT).trim() || 'Layer'
}

function validBackground(b: unknown): b is Background {
  return (
    b === 'transparent' || (typeof b === 'string' && /^#[0-9a-f]{6}$/i.test(b))
  )
}

function checkMeta(meta: DocumentMeta) {
  const okSize = (n: number) =>
    Number.isInteger(n) && n >= 1 && n <= MAX_DIMENSION
  if (typeof meta.id !== 'string' || !meta.id)
    throw new Error('Invalid document id')
  if (typeof meta.title !== 'string') throw new Error('Invalid document title')
  if (!okSize(meta.width) || !okSize(meta.height))
    throw new Error('Canvas dimensions exceed the supported limit')
  if (!Number.isFinite(meta.dpi) || meta.dpi <= 0)
    throw new Error('Invalid document resolution')
  if (!validBackground(meta.background))
    throw new Error('Invalid canvas background')
}

export class DocumentState {
  private _meta: DocumentMeta
  private _layers: MutableLayer[]
  private activeId: string
  private _visualVersion = 0

  private constructor(meta: DocumentMeta, layers: MutableLayer[]) {
    this._meta = { ...meta }
    this._layers = layers
    this.activeId = layers[layers.length - 1].id
  }

  static fromLayers(meta: DocumentMeta, layers: NewLayer[]): DocumentState {
    checkMeta(meta)
    if (!layers.length || layers.length > MAX_LAYERS)
      throw new Error('Invalid layer count')
    if (new Set(layers.map((l) => l.id)).size !== layers.length)
      throw new Error('Duplicate layer identifiers')
    const made = layers.map((l) => {
      DocumentState.checkRaster(meta, l.raster)
      return {
        id: l.id,
        ...DocumentState.cleanProps(l.props),
        raster: l.raster,
        version: 0,
      }
    })
    return new DocumentState(meta, made)
  }

  private static checkRaster(
    meta: Pick<DocumentMeta, 'width' | 'height'>,
    r: RasterSurface,
  ) {
    if (r.released) throw new Error('This raster was released')
    if (r.width !== meta.width || r.height !== meta.height)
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

  // Validates every key before changing anything, so a bad patch leaves the
  // layer untouched. Returns the keys whose value actually changed.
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
  // Increases on any change that can alter the composited picture.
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

  updateMeta(patch: {
    title?: string
    cloudId?: string | null
  }): DocumentChange | null {
    const next: { title?: string; cloudId?: string | null } = {}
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
      } else throw new Error(`Unknown document property ${key}`)
    }
    const keys: ('title' | 'cloudId')[] = []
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
    if (!keys.length) return null
    this._meta = meta
    return { kind: 'meta', keys }
  }

  insertLayer(layer: NewLayer, index: number): DocumentChange {
    if (this._layers.length >= MAX_LAYERS) throw new Error('Maximum 40 layers')
    if (this._layers.some((l) => l.id === layer.id))
      throw new Error('Duplicate layer identifiers')
    if (!Number.isInteger(index) || index < 0 || index > this._layers.length)
      throw new Error('Invalid layer position')
    DocumentState.checkRaster(this._meta, layer.raster)
    this._layers.splice(index, 0, {
      id: layer.id,
      ...DocumentState.cleanProps(layer.props),
      raster: layer.raster,
      version: 0,
    })
    this._visualVersion++
    return { kind: 'structure' }
  }

  // The caller releases the removed layer's raster.
  removeLayer(id: string): { change: DocumentChange; removed: Layer } {
    const index = this._layers.findIndex((l) => l.id === id)
    if (index < 0) throw new Error('Unknown layer')
    if (this._layers.length === 1)
      throw new Error('The document must contain at least one layer')
    const layer = this._layers[index]
    if (layer.locked) throw new Error('Unlock the layer before deleting it')
    this._layers.splice(index, 1)
    // The neighbour takes the place of a removed active layer: the layer
    // now at the same position, or the one below when the top was removed.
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

  // Swaps a layer's raster in one step and returns the old one for the
  // caller to release. Merging into a locked layer is refused; restoring a
  // layer's earlier pixels is allowed even if it was locked since.
  replaceRaster(
    id: string,
    raster: RasterSurface,
    options: { restore?: boolean } = {},
  ): { change: DocumentChange; old: RasterSurface } {
    const layer = this.find(id)
    if (layer.locked && !options.restore)
      throw new Error('Unlock the layer first')
    DocumentState.checkRaster(this._meta, raster)
    const old = layer.raster
    layer.raster = raster
    layer.version++
    this._visualVersion++
    return {
      change: {
        kind: 'pixels',
        layerId: id,
        rect: {
          x: 0,
          y: 0,
          width: this._meta.width,
          height: this._meta.height,
        },
      },
      old,
    }
  }

  // Records that a stroke changed pixels inside `rect`. Lock and visibility
  // are not checked: a stroke keeps painting the layer it started on.
  markPixels(id: string, rect: Rect): DocumentChange | null {
    const layer = this.find(id)
    const clipped = clipRect(rect, this._meta.width, this._meta.height)
    if (!clipped) return null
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
      if (!(Number.isFinite(l.opacity) && l.opacity >= 0 && l.opacity <= 1))
        breaches.push(`layer ${l.id} opacity ${l.opacity}`)
      if (typeof l.visible !== 'boolean' || typeof l.locked !== 'boolean')
        breaches.push(`layer ${l.id} flags`)
      if (!BLEND_MODES.includes(l.blend)) breaches.push(`layer ${l.id} blend`)
    }
    if (!ids.has(this.activeId)) breaches.push('active layer missing')
    try {
      checkMeta(this._meta)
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
