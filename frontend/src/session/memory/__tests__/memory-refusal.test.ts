import { describe, expect, it } from 'vitest'
import {
  RasterBudgetError,
  type CapacityEstimate,
} from '../../../editor/raster/memory-budget'
import {
  closingHelps,
  explainRefusal,
  explainStepRefusal,
  refusalText,
  wouldFit,
} from '../memory-refusal'

const MiB = 1024 * 1024
const estimate = (live: number, need: number, budget = 64) => ({
  live: live * MiB,
  steady: need * MiB,
  peak: (live + need) * MiB,
  budget: budget * MiB,
  over: live + need > budget,
})

describe('a refusal for lack of memory', () => {
  it('names the need, what is free, and how many documents are open', () => {
    expect(refusalText(estimate(40, 30), 3, 'Study')).toBe(
      '“Study” needs about 30 MiB of canvas memory, and 24 MiB are free. 3 documents are open. Close one or more and try again.',
    )
    expect(refusalText(estimate(70, 30), 1)).toBe(
      'This needs about 30 MiB of canvas memory, and 0 MiB are free. 1 document is open. Close it and try again.',
    )
  })

  it('advises to close documents only when that can help', () => {
    const error = new RasterBudgetError(estimate(40, 30))
    const helps = (closable: number, kept?: number) =>
      closingHelps(explainRefusal(error, { open: 2, closable, kept }))
    expect(helps(1, 0)).toBe(true)
    expect(helps(1, 34 * MiB)).toBe(true)
    expect(helps(1, 35 * MiB)).toBe(false)
    expect(helps(0, 0)).toBe(false)
    expect(explainRefusal(error, { open: 2, closable: 0 })).toBe(error)
  })

  it('lets a stored project of any size be opened alone', () => {
    const error = new RasterBudgetError(estimate(40, 200))
    expect(closingHelps(explainRefusal(error, { open: 1, closable: 1 }))).toBe(
      true,
    )
    expect(wouldFit(estimate(40, 200), 0)).toBe(false)
  })

  it('leaves other errors alone', () => {
    const error = new Error('Broken')
    expect(explainRefusal(error, { open: 2, closable: 1 })).toBe(error)
    expect(closingHelps(error)).toBe(false)
  })
})

describe('a refused undo or redo', () => {
  const MIB = 1024 ** 2
  // Needs 40 MiB more than is in use, and 10 are free.
  const refusal = new RasterBudgetError({
    live: 90 * MIB,
    steady: 130 * MIB,
    peak: 130 * MIB,
    budget: 100 * MIB,
    over: true,
  } as CapacityEstimate)
  const explain = (documents: {
    open: number
    closable: number
    kept: number
  }) =>
    explainStepRefusal(refusal, 'Undo of “Crop to 80 × 60”', documents) as Error
  const facts =
    'Undo of “Crop to 80 × 60” needs about 40 MiB of canvas memory, and 10 MiB are free. Nothing was changed. '

  it('says whether closing other documents makes enough room', () => {
    const helps = explain({ open: 3, closable: 2, kept: 60 * MIB })
    expect(helps.message).toBe(
      facts + '3 documents are open. Close one or more and try again.',
    )
    expect(closingHelps(helps)).toBe(true)
    const notEnough = explain({ open: 2, closable: 1, kept: 61 * MIB })
    expect(notEnough.message).toBe(
      facts +
        'Closing other documents would not be enough. Drawing, saving and exporting still work.',
    )
    expect(closingHelps(notEnough)).toBe(false)
    const alone = explain({ open: 1, closable: 0, kept: 0 })
    expect(alone.message).toBe(
      facts +
        'No other document is open that could be closed. Drawing, saving and exporting still work.',
    )
  })

  it('passes other errors on', () => {
    const error = new Error('Something else')
    expect(
      explainStepRefusal(error, 'Undo', { open: 1, closable: 0, kept: 0 }),
    ).toBe(error)
  })
})
