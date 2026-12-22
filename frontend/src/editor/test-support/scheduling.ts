// Runs animation frames only when the test asks, so tests control exactly
// when the renderer draws.
export function manualScheduler() {
  let next = 1
  const pending = new Map<number, () => void>()
  return {
    request(cb: () => void) {
      const id = next++
      pending.set(id, cb)
      return id
    },
    cancel(id: number) {
      pending.delete(id)
    },
    get pending() {
      return pending.size
    },
    run() {
      const due = [...pending.values()]
      pending.clear()
      for (const cb of due) cb()
      return due.length
    },
  }
}

// Lets pending promise callbacks run.
export async function flushPromises() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
