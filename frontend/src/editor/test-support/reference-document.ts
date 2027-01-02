// A second, much simpler version of a document and its steps, to compare the engine with.
// It keeps complete copies of all pixels and knows no strips, painted areas or memory
// limits, so it cannot share their mistakes.
import type { Background, DocumentState } from '../document/document-state'
import type { LayerInfo } from '../document/drawing-document'
import type { Rect, Size } from '../geometry'
import type { PixelCanvas } from './pixel-canvas'

type Pixels = Uint8ClampedArray
type Properties = { dpi?: number; background?: Background }
type Step =
  | { kind: 'stroke'; layerId: string; before: Pixels; after: Pixels }
  | { kind: 'properties'; before: Properties; after: Properties }
  // `bounds` leads back, and `stored` holds every layer from before the change.
  | { kind: 'bounds'; bounds: Rect; stored: Map<string, Pixels> }

export interface ReferenceState extends Size {
  dpi: number
  background: Background
  layers: (LayerInfo & { pixels: Pixels })[]
}

const STEP_LIMIT = 12

export function stateOfDocument(document: DocumentState): ReferenceState {
  const { width, height, dpi, background } = document.meta
  return {
    width,
    height,
    dpi,
    background,
    layers: document.info().map((info, i) => ({
      ...info,
      pixels: (
        document.layers[i].raster.canvas as unknown as PixelCanvas
      ).data.slice(),
    })),
  }
}

export class ReferenceDocument {
  private done: Step[] = []
  private undone: Step[] = []

  constructor(readonly state: ReferenceState) {}

  get undoKinds() {
    return this.done.map(({ kind }) => kind)
  }
  get redoKinds() {
    return this.undone.map(({ kind }) => kind)
  }

  private find(id: string) {
    return this.state.layers.find((layer) => layer.id === id)!
  }
  private add(step: Step) {
    this.done.push(step)
    if (this.done.length > STEP_LIMIT) this.done.shift()
    this.undone = []
  }

  // What the brush painted is not the subject here, so the caller says it.
  stroke(layerId: string, after: Pixels) {
    const layer = this.find(layerId)
    this.add({ kind: 'stroke', layerId, before: layer.pixels, after })
    layer.pixels = after
  }

  changeProperties(after: Properties) {
    const { dpi, background } = this.state
    this.add({ kind: 'properties', before: { dpi, background }, after })
    Object.assign(this.state, after)
  }

  changeBounds(bounds: Rect) {
    this.add(this.move(bounds))
  }

  // Pixels from outside the present canvas come from the stored copy of the same layer.
  private move(bounds: Rect, earlier?: Map<string, Pixels>): Step {
    const { width, height, layers } = this.state
    const stored = new Map(layers.map(({ id, pixels }) => [id, pixels]))
    for (const layer of layers) {
      const moved = new Uint8ClampedArray(bounds.width * bounds.height * 4)
      const kept = earlier?.get(layer.id)
      for (let y = 0; y < bounds.height; y++)
        for (let x = 0; x < bounds.width; x++) {
          const [fromX, fromY] = [x + bounds.x, y + bounds.y]
          const inside =
            fromX >= 0 && fromY >= 0 && fromX < width && fromY < height
          const source = inside ? layer.pixels : kept
          const from = inside
            ? (fromY * width + fromX) * 4
            : (y * bounds.width + x) * 4
          const to = (y * bounds.width + x) * 4
          for (let part = 0; source && part < 4; part++)
            moved[to + part] = source[from + part]
        }
      layer.pixels = moved
    }
    this.state.width = bounds.width
    this.state.height = bounds.height
    return {
      kind: 'bounds',
      bounds: { x: 0 - bounds.x, y: 0 - bounds.y, width, height },
      stored,
    }
  }

  undo() {
    const step = this.done.pop()
    if (step) this.undone.push(this.apply(step, 'before'))
  }
  redo() {
    const step = this.undone.pop()
    if (step) this.done.push(this.apply(step, 'after'))
  }
  private apply(step: Step, side: 'before' | 'after'): Step {
    if (step.kind === 'bounds') return this.move(step.bounds, step.stored)
    if (step.kind === 'stroke') this.find(step.layerId).pixels = step[side]
    else Object.assign(this.state, step[side])
    return step
  }

  insert(info: LayerInfo, index: number, copyOf?: string) {
    const { width, height, layers } = this.state
    const pixels = copyOf
      ? this.find(copyOf).pixels.slice()
      : new Uint8ClampedArray(width * height * 4)
    layers.splice(index, 0, { ...info, pixels })
  }
  reorder(id: string, index: number) {
    const { layers } = this.state
    const layer = this.find(id)
    layers.splice(layers.indexOf(layer), 1)
    layers.splice(index, 0, layer)
  }
  edit(id: string, patch: Partial<LayerInfo>) {
    Object.assign(this.find(id), patch)
  }
  // Steps may refer to a layer that goes away, so none is left.
  remove(id: string) {
    this.state.layers.splice(this.state.layers.indexOf(this.find(id)), 1)
    this.done = []
    this.undone = []
  }
  // As with strokes, the caller says what the merged layer holds.
  merge(topId: string, lowerId: string, pixels: Pixels) {
    this.remove(topId)
    Object.assign(this.find(lowerId), { opacity: 1, pixels })
  }
}
