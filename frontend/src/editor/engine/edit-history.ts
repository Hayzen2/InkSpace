import type { Background } from '../document/document-state'
import type { Rect, Size } from '../geometry'
import type { CutPixels } from '../raster/cut-pixels'

const STEP_LIMIT = 12

export type StrokeStep = {
  kind: 'stroke'
  layerId: string
  before: string
  after: string
  region: Rect
  // The painted area of the layer before the stroke.
  paintedBefore: Rect | null
}

export type BoundsAction = 'resize' | 'crop'
export type BoundsStep = {
  kind: 'bounds'
  action: BoundsAction
  // The size that the step gave the canvas.
  to: Size
  // What the next undo or redo applies: the other canvas in pixels of the present one.
  bounds: Rect
  // The pixels that come back with it, and the painted areas of that time.
  cut: CutPixels
  painted: ReadonlyMap<string, Rect | null>
}

// Only what the step changed.
export type Properties = { dpi?: number; background?: Background }
export type PropertyStep = {
  kind: 'properties'
  before: Properties
  after: Properties
}

export type EditStep = StrokeStep | BoundsStep | PropertyStep

const cutOf = (step: EditStep | undefined) =>
  step?.kind === 'bounds' ? step.cut : undefined

// Undo and redo steps in the order they were made. A step moves only after its change
// was made, so callers read it first and confirm afterwards. The history owns the cut
// pixels of its steps, and releases them with every step that goes away.
export class EditHistory {
  private done: EditStep[] = []
  private undone: EditStep[] = []

  get canUndo() {
    return this.done.length > 0
  }
  get canRedo() {
    return this.undone.length > 0
  }
  get entries(): readonly EditStep[] {
    return this.done
  }
  private get all() {
    return [...this.done, ...this.undone]
  }
  // The PNG data URLs that undo and redo can still reach.
  images(): string[] {
    return this.all.flatMap((step) =>
      step.kind === 'stroke' ? [step.before, step.after] : [],
    )
  }
  keptRasters(): number {
    return this.all.reduce((sum, step) => sum + (cutOf(step)?.count ?? 0), 0)
  }

  // Bytes of the cut pixels.
  keptBytes(): number {
    return this.all.reduce((sum, step) => sum + (cutOf(step)?.bytes ?? 0), 0)
  }

  add(step: EditStep) {
    const dropped = this.undone
    this.undone = []
    this.done.push(step)
    if (this.done.length > STEP_LIMIT) dropped.push(this.done.shift()!)
    for (const each of dropped) cutOf(each)?.release()
  }

  nextUndo(): EditStep | undefined {
    return this.done[this.done.length - 1]
  }
  nextRedo(): EditStep | undefined {
    return this.undone[this.undone.length - 1]
  }
  // A step can be replaced by its reverse, when going back is another change than going
  // forward was.
  confirmUndo(reverse?: EditStep) {
    this.move(this.done, this.undone, reverse)
  }
  confirmRedo(reverse?: EditStep) {
    this.move(this.undone, this.done, reverse)
  }
  private move(from: EditStep[], to: EditStep[], reverse?: EditStep) {
    const step = from.pop()!
    to.push(reverse ?? step)
    if (reverse) cutOf(step)?.release()
  }

  clear() {
    for (const step of this.all) cutOf(step)?.release()
    this.done = []
    this.undone = []
  }
}
