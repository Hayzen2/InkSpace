export interface SavePreparation {
  // Waits for a place, runs the work and gives the place back, also after a failure.
  run<T>(work: () => Promise<T>): Promise<T>
}

// Packing holds a project several times over in memory, so only a few run at once, in
// the order they were asked for. Never wait for storage inside the work: storage may
// not answer, and would keep the place from all other documents.
export function createSavePreparation(limit = 1): SavePreparation {
  let running = 0
  const waiting: (() => void)[] = []
  return {
    async run(work) {
      // A place that is given back goes straight to the next one waiting.
      if (running < limit) running++
      else await new Promise<void>((resolve) => waiting.push(resolve))
      try {
        return await work()
      } finally {
        const next = waiting.shift()
        if (next) next()
        else running--
      }
    },
  }
}

// Everything that packs a project uses this one.
export const savePreparation = createSavePreparation()
