// Orders storage writes per project. A snapshot is numbered when it is
// taken; writes for one project run one at a time, and a write whose turn
// comes after a newer snapshot of the same project was queued or written is
// skipped, so stored data never goes back to an older state.

export interface QueuedWrite {
  id: string
  // From `nextSeq()`, taken at the moment the snapshot was captured.
  seq: number
  write: () => Promise<void>
}

export type WriteResult = 'written' | 'skipped'

export interface SaveQueue {
  nextSeq(): number
  enqueue(write: QueuedWrite): Promise<WriteResult>
  // Resolves once every write queued so far for this project has settled,
  // whether it succeeded or not.
  flush(id: string): Promise<void>
}

export function createSaveQueue(): SaveQueue {
  let seq = 0
  const tails = new Map<string, Promise<void>>()
  const newest = new Map<string, number>()
  return {
    nextSeq: () => ++seq,
    enqueue(w) {
      newest.set(w.id, Math.max(newest.get(w.id) ?? 0, w.seq))
      const turn = async (): Promise<WriteResult> => {
        if ((newest.get(w.id) ?? 0) > w.seq) return 'skipped'
        await w.write()
        return 'written'
      }
      // With nothing queued, the turn starts now, before any newer snapshot
      // can be enqueued and make this one look stale.
      const previous = tails.get(w.id)
      const run = previous ? previous.then(turn) : turn()
      // A failed write must not stop the writes queued behind it.
      const tail = run.then(
        () => {},
        () => {},
      )
      tails.set(w.id, tail)
      void tail.then(() => {
        if (tails.get(w.id) === tail) tails.delete(w.id)
      })
      return run
    },
    flush: (id) => tails.get(id) ?? Promise.resolve(),
  }
}

// The one queue for every write the editor makes to local storage.
export const saveQueue = createSaveQueue()
