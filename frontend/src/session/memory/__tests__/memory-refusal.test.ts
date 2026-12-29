import { describe, expect, it } from 'vitest'
import { RasterBudgetError } from '../../../editor/raster/memory-budget'
import {
  closingHelps,
  explainRefusal,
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
