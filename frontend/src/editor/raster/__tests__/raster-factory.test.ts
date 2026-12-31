import { describe, it, expect } from 'vitest'
import {
  ALLOCATION_MESSAGE,
  RasterAllocationError,
  createRasterFactory,
} from '../raster-factory'
import {
  RASTER_BUDGET_CEILING,
  RasterBudgetError,
  budgetFor,
} from '../memory-budget'
import {
  compositePixel,
  normalOver,
  pixelCanvas,
} from '../../test-support/pixel-canvas'
import {
  fakeCanvasSource,
  fakeRasterFactory,
} from '../../test-support/fake-rasters'

const MiB = 1024 * 1024
const GiB = 1024 * MiB

describe('raster factory accounting', () => {
  it('counts live rasters and bytes for layer and temporary rasters', () => {
    const f = fakeRasterFactory()
    const a = f.create(10, 10)
    const b = f.create(4, 5, 'temp')
    expect(f.live).toBe(2)
    expect(f.liveBytes).toBe(400 + 80)
    expect(a.bytes).toBe(400)
    expect(b.purpose).toBe('temp')
  })

  it('release is idempotent and updates accounting', () => {
    const f = fakeRasterFactory()
    const a = f.create(10, 10)
    a.release()
    a.release()
    expect(f.live).toBe(0)
    expect(f.liveBytes).toBe(0)
    expect(a.released).toBe(true)
    // The backing store is freed, as setting a canvas to 0 × 0 does.
    expect(f.fake.created[0].width).toBe(0)
  })

  it('a released raster throws on use', () => {
    const f = fakeRasterFactory()
    const a = f.create(2, 2)
    a.release()
    expect(() => a.ctx).toThrow('released')
    expect(() => a.canvas).toThrow('released')
  })

  it('handing over ends the counting and keeps the pixels', () => {
    const f = fakeRasterFactory()
    const a = f.create(10, 10, 'display')
    const { canvas } = a
    let changes = 0
    f.onChange = () => changes++
    expect(a.handOver().canvas).toBe(canvas)
    expect([f.live, f.liveBytes, changes]).toEqual([0, 0, 1])
    expect(canvas.width).toBe(10)
    // Whoever has it now frees it.
    a.release()
    expect([canvas.width, changes]).toEqual([10, 1])
    expect(() => a.canvas).toThrow('released')
    expect(() => a.handOver()).toThrow('released')
  })

  it('fails the n-th allocation with the memory message and changes nothing', () => {
    const f = fakeRasterFactory({ failOn: 2 })
    f.create(4, 4)
    expect(() => f.create(4, 4)).toThrow(RasterAllocationError)
    expect(() => fakeRasterFactory({ failOn: 1 }).create(1, 1)).toThrow(
      ALLOCATION_MESSAGE,
    )
    expect(f.live).toBe(1)
    expect(f.liveBytes).toBe(64)
  })

  it('treats a failed probe as an allocation failure and frees the canvas', () => {
    const f = fakeRasterFactory({ probeFailOn: 1 })
    expect(() => f.create(8, 8)).toThrow(RasterAllocationError)
    expect(f.live).toBe(0)
    expect(f.fake.created[0].width).toBe(0)
  })

  it('leaves the probe pixel transparent and the context state unchanged', () => {
    const f = fakeRasterFactory()
    const r = f.create(3, 2)
    const canvas = f.fake.created[0]
    expect(Array.from(canvas.data)).toEqual(new Array(24).fill(0))
    expect(canvas.ctx.stateSnapshot()).toMatchObject({
      fillStyle: '#000000',
      depth: 0,
    })
    expect(r.width).toBe(3)
  })

  it('rejects invalid sizes without allocating', () => {
    const fake = fakeCanvasSource()
    const f = createRasterFactory({ budget: 1000, createCanvas: fake.source })
    for (const [w, h] of [
      [0, 1],
      [1, -1],
      [1.5, 2],
      [NaN, 1],
    ])
      expect(() => f.create(w, h)).toThrow()
    expect(fake.count()).toBe(0)
  })
})

describe('capacity estimates', () => {
  // Current: one 500² layer plus a 500² display = 2,000,000 live bytes.
  const setup = (budget = GiB) => {
    const f = fakeRasterFactory({ budget })
    f.create(500, 500)
    f.setDisplayBytes(500 * 500 * 4)
    return f
  }
  const current = { width: 500, height: 500, layers: 1 }

  it('matches the peak table for every operation', () => {
    const f = setup()
    const b = 1000 * 1000 * 4
    const bc = 500 * 500 * 4
    const next = { width: 1000, height: 1000, layers: 2 }
    expect(f.estimate({ kind: 'open', next })).toMatchObject({
      live: 2 * bc,
      peak: 2 * bc + 2 * b + b + b,
      steady: 3 * b,
    })
    expect(f.estimate({ kind: 'open', next }).peak).toBe(18_000_000)
    expect(f.estimate({ kind: 'new', next }).peak).toBe(2 * bc + 3 * b + b)
    // All layers and the display are new, beside what is kept.
    const bounds = { kind: 'bounds', layers: 1, current, next } as const
    expect(f.estimate({ ...bounds, cut: 40, otherDisplay: 0 })).toMatchObject({
      peak: 2 * bc + 2 * b + 40,
      steady: 2 * b + 40,
    })
    expect(f.estimate({ kind: 'grow', current }).peak).toBe(3 * bc)
    expect(f.estimate({ kind: 'restore', current }).peak).toBe(4 * bc)
    expect(f.estimate({ kind: 'export', current }).peak).toBe(3 * bc)
  })

  it('includes live temporary and in-flight rasters', () => {
    const f = setup()
    const next = { width: 1000, height: 1000, layers: 2 }
    const before = f.estimate({ kind: 'open', next }).peak
    const temp = f.create(1000, 1000, 'temp')
    expect(f.estimate({ kind: 'open', next }).peak).toBe(before + 4_000_000)
    temp.release()
    expect(f.estimate({ kind: 'open', next }).peak).toBe(before)
  })

  it('marks an estimate over when the peak exceeds the budget', () => {
    const f = setup(2_999_999)
    expect(f.estimate({ kind: 'grow', current })).toMatchObject({
      peak: 3_000_000,
      budget: 2_999_999,
      over: true,
    })
    const g = setup(3_000_000)
    expect(g.estimate({ kind: 'grow', current }).over).toBe(false)
  })

  it('check throws a budget error carrying the estimate, unless allowed', () => {
    const f = setup(2_000_000)
    expect(() => f.check({ kind: 'grow', current })).toThrow(RasterBudgetError)
    try {
      f.check({ kind: 'grow', current })
    } catch (e) {
      expect((e as RasterBudgetError).estimate.peak).toBe(3_000_000)
      expect((e as Error).message).toMatch(/about 3 MiB.*2 MiB/)
    }
    expect(f.check({ kind: 'grow', current }, { allowOver: true }).over).toBe(
      true,
    )
  })
})

describe('budget', () => {
  it('keeps the provisional ceiling at 1 GiB', () => {
    expect(RASTER_BUDGET_CEILING).toBe(GiB)
  })

  it('lowers the budget to a quarter of device memory and never raises it', () => {
    expect(budgetFor(GiB, 2)).toBe(512 * MiB)
    expect(budgetFor(GiB, 8)).toBe(GiB)
    expect(budgetFor(GiB)).toBe(GiB)
    for (const bad of [0, -1, NaN, Infinity])
      expect(budgetFor(GiB, bad)).toBe(GiB)
  })

  it('low device memory still allows default canvases', () => {
    const f = createRasterFactory({
      budget: budgetFor(GiB, 2),
      createCanvas: fakeCanvasSource().source,
    })
    for (const next of [
      { width: 1280, height: 800, layers: 1 },
      { width: 2480, height: 3508, layers: 1 },
    ])
      expect(f.estimate({ kind: 'new', next }).over).toBe(false)
  })
})

describe('pixel canvas reference', () => {
  it('composites each operation per the W3C formulas', () => {
    const dst: [number, number, number, number] = [200, 100, 50, 255]
    const src: [number, number, number, number] = [100, 200, 255, 128]
    // Opaque destination: result = (1 − αs)·Cb + αs·B(Cb, Cs), αs = 128/255.
    const as = 128 / 255
    const mix = (b: number, cb: number) =>
      Math.round(((1 - as) * cb + as * b) * 255)
    const c = (v: number) => v / 255
    expect(compositePixel('source-over', dst, src, 1)).toEqual([
      mix(c(100), c(200)),
      mix(c(200), c(100)),
      mix(c(255), c(50)),
      255,
    ])
    expect(compositePixel('multiply', dst, src, 1)).toEqual([
      mix(c(200) * c(100), c(200)),
      mix(c(100) * c(200), c(100)),
      mix(c(50) * c(255), c(50)),
      255,
    ])
    const screen = (b: number, s: number) => b + s - b * s
    expect(compositePixel('screen', dst, src, 1)[0]).toBe(
      mix(screen(c(200), c(100)), c(200)),
    )
    // Overlay with a dark destination channel multiplies, a light one screens.
    expect(compositePixel('overlay', dst, src, 1)[2]).toBe(
      mix(2 * c(255) * c(50), c(50)),
    )
    expect(compositePixel('destination-out', dst, src, 1)).toEqual([
      200,
      100,
      50,
      Math.round((1 - as) * 255),
    ])
  })

  it('normalOver matches hand-computed fixtures', () => {
    expect(normalOver([0, 0, 0, 0], [10, 20, 30, 255])).toEqual([
      10, 20, 30, 255,
    ])
    expect(normalOver([0, 0, 255, 255], [255, 0, 0, 128])).toEqual([
      128, 0, 127, 255,
    ])
    // Two half-transparent layers over transparency: α = 0.5 + 0.5 × 0.5.
    expect(normalOver([0, 0, 255, 128], [255, 0, 0, 128])[3]).toBe(192)
  })

  it('draws only inside the given rectangle', () => {
    const c = pixelCanvas(4, 4)
    c.ctx.fillStyle = '#ff0000'
    c.ctx.fillRect(1, 1, 2, 2)
    const alpha = Array.from(c.data).filter((_, i) => i % 4 === 3)
    expect(alpha).toEqual([
      0, 0, 0, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 0, 0, 0,
    ])
  })
})
