import { describe, expect, it, vi } from 'vitest'
import {
  H,
  W,
  openNow,
  project,
  setup,
  stroke,
  type EngineSetup,
} from '../../test-support/engine-test-kit'
import { fakePng } from '../../test-support/fake-decoder'
import { flushPromises } from '../../test-support/scheduling'
import {
  RasterAllocationError,
  type RasterSurface,
} from '../../raster/raster-factory'
import { RasterBudgetError } from '../../raster/memory-budget'
import { blankDocument } from '../../document/drawing-document'

// One layer of the usual test canvas.
const B = W * H * 4
const LARGE = { width: 2 * W, height: H }

async function add(t: EngineSetup, ...args: Parameters<typeof project>) {
  await expect(openNow(t, project(...args))).resolves.toBe('opened')
  return t.engine.activeDocument!
}

describe('estimates with several documents', () => {
  it('add the display of the largest one to everything in use', async () => {
    const t = setup()
    const large = await add(t, 'a', [''], LARGE)
    const small = await add(t, 'b', ['', ''])
    // The large layer, two small ones, and room to show the large one again.
    const inUse = 2 * B + 2 * B + 2 * B
    const next = { width: W, height: H, layers: 1 }
    for (const document of [small, large]) {
      t.engine.show(document)
      expect(t.engine.estimateNew(next)).toMatchObject({
        live: inUse,
        peak: inUse + 3 * B,
      })
    }
    t.engine.show(small)
    expect(t.rasters.displayBytes).toBe(B)
    t.engine.close(large)
    expect(t.engine.estimateNew(next).live).toBe(3 * B)
    t.engine.close(small)
    expect(t.engine.estimateNew(next).live).toBe(0)
  })

  it('count rasters of an opening and temporary ones', async () => {
    const t = setup()
    await add(t, 'a', [''])
    const next = { width: W, height: H }
    const before = t.engine.estimateNew(next).live
    const opening = t.engine.open(project('b', ['#ff0000', '#00ff00']))
    expect(t.engine.estimateNew(next).live).toBe(before + B)
    t.engine.cancelPendingOpen()
    expect(t.engine.estimateNew(next).live).toBe(before)
    const temporary: RasterSurface = t.rasters.create(W, H, 'temp')
    expect(t.engine.estimateNew(next).live).toBe(before + B)
    temporary.release()
    await t.decoder.drain()
    await expect(opening).resolves.toBe('superseded')
    expect(t.engine.estimateNew(next).live).toBe(before)
  })

  it('never let a switch use more than was checked', async () => {
    const t = setup()
    const documents = [
      await add(t, 'a', [''], LARGE),
      await add(t, 'b', ['']),
      await add(t, 'c', ['', ''], { width: 3, height: 3 }),
    ]
    const checked = t.engine.estimateNew({ width: 1, height: 1 }).live
    for (const document of [...documents, ...documents.reverse()]) {
      t.engine.show(document)
      const used = t.rasters.liveBytes + t.rasters.displayBytes
      expect(used).toBeLessThanOrEqual(checked)
    }
  })
})

describe('without enough memory', () => {
  // Just enough to open three documents with four layers together.
  const full = () => setup({ budget: 7 * B })
  const fill = async (t: EngineSetup) => [
    await add(t, 'a', ['#ff0000']),
    await add(t, 'b', ['']),
    await add(t, 'c', ['', '']),
  ]

  it('nothing is allocated and every document stays as it was', async () => {
    const t = full()
    const [first] = await fill(t)
    stroke(t)
    t.engine.setActive('c-L2')
    const before = t.engine.documents().map((d) => d.serialize())
    const figures = [t.rasters.live, t.engine.usage()]
    const made = t.rasters.fake.count()
    const current = { width: W, height: H, layers: 2 }
    const attempts: (() => unknown)[] = [
      () => t.engine.open(project('d', [''])),
      () => t.engine.open(blankDocument({ width: W, height: H })),
      () => t.engine.checkCapacity({ kind: 'resize', current, next: current }),
    ]
    for (let round = 0; round < 3; round++)
      for (const attempt of attempts)
        await expect((async () => attempt())()).rejects.toThrow(
          RasterBudgetError,
        )
    expect(t.rasters.fake.count()).toBe(made)
    expect(t.engine.documents().map((d) => d.serialize())).toEqual(before)
    expect([t.rasters.live, t.engine.usage()]).toEqual(figures)
    expect(t.engine.canUndo()).toBe(true)
    t.engine.close(first)
    await expect(t.engine.open(project('d', ['']))).resolves.toBe('opened')
  })

  it('no layer can be added, duplicated or merged', async () => {
    const t = setup({ budget: 6 * B })
    const first = await add(t, 'a', [''])
    await add(t, 'b', ['', ''])
    t.engine.checkCapacity({
      kind: 'export',
      current: { width: W, height: H, layers: 2 },
    })
    // The rest of the budget.
    const taken = t.rasters.create(2 * W, H)
    const made = t.rasters.fake.count()
    for (let round = 0; round < 3; round++) {
      expect(() => t.engine.addLayer()).toThrow(RasterBudgetError)
      expect(() => t.engine.duplicate()).toThrow(RasterBudgetError)
      expect(() => t.engine.merge()).toThrow(RasterBudgetError)
    }
    expect(t.rasters.fake.count()).toBe(made)
    expect(t.engine.list()).toHaveLength(2)
    taken.release()
    t.engine.close(first)
    t.engine.addLayer()
    expect(t.engine.list()).toHaveLength(3)
  })

  it('a document that was accepted over the budget lets nothing follow it', async () => {
    const t = setup({ budget: 3 * B })
    const big = project('big', ['', '', ''])
    await expect(t.engine.open(big, { allowOverBudget: true })).resolves.toBe(
      'opened',
    )
    const made = t.rasters.fake.count()
    for (let round = 0; round < 3; round++) {
      await expect(t.engine.open(project('a', ['']))).rejects.toThrow(
        RasterBudgetError,
      )
      expect(() => t.engine.addLayer()).toThrow(RasterBudgetError)
    }
    expect(t.rasters.fake.count()).toBe(made)
    stroke(t)
    const undo = t.engine.undo()
    await t.decoder.drain()
    await undo
    expect((await t.engine.exportPNG()).size).toBeGreaterThan(0)
    expect(t.engine.activeDocument!.serialize().id).toBe('big')
  })

  it('an accepted opening that cannot be allocated leaves no trace', async () => {
    const t = setup({ budget: 3 * B })
    t.failAllocation(3)
    const big = project('big', ['', '', ''])
    await expect(
      t.engine.open(big, { allowOverBudget: true }),
    ).rejects.toBeInstanceOf(RasterAllocationError)
    expect(t.engine.documents()).toEqual([])
    expect(t.rasters.live).toBe(0)
    expect(t.engine.estimateNew({ width: 1, height: 1 }).live).toBe(0)
  })
})

describe('memory beside the rasters', () => {
  it('counts each image once, with undo and redo steps', async () => {
    const t = setup()
    const red = fakePng(W, H, '#ff0000')
    await add(t, 'a', ['#ff0000', ''])
    const a = t.engine.activeDocument!
    expect(t.engine.usage()).toEqual({
      encodedLayers: red.length,
      history: 0,
      snapshots: 0,
    })
    t.engine.setActive('a-L1')
    stroke(t)
    const drawn = a.serialize().layers[0].png!
    expect(t.engine.usage()).toEqual({
      encodedLayers: drawn.length,
      history: red.length,
      snapshots: 0,
    })
    const undo = t.engine.undo()
    await t.decoder.drain()
    await undo
    expect(t.engine.usage()).toEqual({
      encodedLayers: red.length,
      history: drawn.length,
      snapshots: 0,
    })
    // Another document adds its own images, and saving adds none.
    await add(t, 'b', ['#00ff00'])
    const both = t.engine.usage()
    expect(both.encodedLayers).toBe(2 * red.length)
    for (const document of t.engine.documents()) document.serialize()
    expect(t.engine.usage()).toEqual(both)
    for (const document of t.engine.documents()) t.engine.close(document)
    expect(t.engine.usage()).toEqual({
      encodedLayers: 0,
      history: 0,
      snapshots: 0,
    })
  })

  it('is never given up because time passes', async () => {
    vi.useFakeTimers()
    try {
      const t = setup()
      const a = await add(t, 'a', ['#ff0000'])
      stroke(t)
      a.preview()
      await add(t, 'b', [''])
      await flushPromises()
      const before = [t.engine.usage(), t.rasters.live, a.previews.size]
      const { encodes, frames } = t.engine.stats()
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000)
      expect(vi.getTimerCount()).toBe(0)
      expect([t.engine.usage(), t.rasters.live, a.previews.size]).toEqual(
        before,
      )
      expect(t.engine.stats()).toMatchObject({ encodes, frames })
    } finally {
      vi.useRealTimers()
    }
  })
})
