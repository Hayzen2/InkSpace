export interface QueuedWrite {
  id: string
  // From `nextSeq()`, called when the snapshot was taken.
  seq: number
  write: () => Promise<void>
}

export type WriteResult = 'written' | 'skipped'

export interface SaveQueue {
  nextSeq(): number
  enqueue(write: QueuedWrite): Promise<WriteResult>
  // For a change that is not a save: it takes its turn too, and is never skipped.
  inTurn<T>(id: string, change: () => Promise<T>): Promise<T>
  // Waits until every write queued so far for this project has ended, even if one
  // failed.
  flush(id: string): Promise<void>
  // Whether a change of this project is waiting or running.
  isBusy(id: string): boolean
}

// All changes of one project run one at a time, and an older snapshot is skipped once
// a newer one is queued, so stored data never goes back in time.
export function createSaveQueue(): SaveQueue {
  let seq = 0
  const tails = new Map<string, Promise<void>>()
  const newest = new Map<string, number>()

  function inTurn<T>(id: string, change: () => Promise<T>): Promise<T> {
    // With nothing queued, start now, before a newer snapshot can be queued and make
    // this one look old.
    const previous = tails.get(id)
    const run = previous ? previous.then(change) : change()
    // A failed change must not stop the ones queued behind it.
    const tail = run.then(
      () => {},
      () => {},
    )
    tails.set(id, tail)
    void tail.then(() => {
      if (tails.get(id) === tail) tails.delete(id)
    })
    return run
  }

  return {
    nextSeq: () => ++seq,
    inTurn,
    enqueue(w) {
      newest.set(w.id, Math.max(newest.get(w.id) ?? 0, w.seq))
      return inTurn(w.id, async () => {
        if ((newest.get(w.id) ?? 0) > w.seq) return 'skipped'
        await w.write()
        return 'written'
      })
    },
    flush: (id) => tails.get(id) ?? Promise.resolve(),
    isBusy: (id) => tails.has(id),
  }
}

// Every save, rename and deletion must use this queue, or the order is not guaranteed.
export const saveQueue = createSaveQueue()
