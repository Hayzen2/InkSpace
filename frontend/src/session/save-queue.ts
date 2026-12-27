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
  // Waits until every write queued so far for this project has ended, even if one
  // failed.
  flush(id: string): Promise<void>
}

// Writes for one project run one at a time, and an older snapshot is skipped once
// a newer one is queued, so stored data never goes back in time.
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
      // With nothing queued, start now, before a newer snapshot can be queued and
      // make this one look old.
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

// Every save of an open document must use this queue, or the order is not guaranteed.
// Other changes of a project wait for it with `flush`, and storage checks the revision.
export const saveQueue = createSaveQueue()
