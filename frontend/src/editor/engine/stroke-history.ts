const HISTORY_LIMIT = 12

export type StrokeEntry = { layerId: string; before: string; after: string }

// Undo and redo steps. An entry moves only after its pixels were restored, so
// callers read it first and confirm afterwards.
export class StrokeHistory {
  private done: StrokeEntry[] = []
  private undone: StrokeEntry[] = []

  get canUndo() {
    return this.done.length > 0
  }
  get canRedo() {
    return this.undone.length > 0
  }
  get entries(): readonly StrokeEntry[] {
    return this.done
  }
  // Size of the stored PNG data URLs that undo can still reach.
  get bytes() {
    return this.done.reduce(
      (sum, entry) => sum + entry.before.length + entry.after.length,
      0,
    )
  }

  add(entry: StrokeEntry) {
    this.done.push(entry)
    if (this.done.length > HISTORY_LIMIT) this.done.shift()
    this.undone = []
  }

  nextUndo(): StrokeEntry | undefined {
    return this.done[this.done.length - 1]
  }
  nextRedo(): StrokeEntry | undefined {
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
