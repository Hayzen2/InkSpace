import type { Background } from '../document/document-state'
import type { Rect } from '../geometry'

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

// Only what the step changed.
export type Properties = { dpi?: number; background?: Background }
export type PropertyStep = {
  kind: 'properties'
  before: Properties
  after: Properties
}

export type EditStep = StrokeStep | PropertyStep

// Undo and redo steps in the order they were made. A step moves only after its change
// was made, so callers read it first and confirm afterwards.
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
  // The PNG data URLs that undo and redo can still reach.
  images(): string[] {
    return [...this.done, ...this.undone].flatMap((step) =>
      step.kind === 'stroke' ? [step.before, step.after] : [],
    )
  }

  add(step: EditStep) {
    this.done.push(step)
    if (this.done.length > STEP_LIMIT) this.done.shift()
    this.undone = []
  }

  nextUndo(): EditStep | undefined {
    return this.done[this.done.length - 1]
  }
  nextRedo(): EditStep | undefined {
    return this.undone[this.undone.length - 1]
  }
  confirmUndo() {
    this.undone.push(this.done.pop()!)
  }
  confirmRedo() {
    this.done.push(this.undone.pop()!)
  }

  clear() {
    this.done = []
    this.undone = []
  }
}
