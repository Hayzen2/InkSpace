import { describe, expect, it } from 'vitest'
import {
  H,
  W,
  openNow,
  project,
  setup,
  stroke,
} from '../../test-support/engine-test-kit'
import { RasterAllocationError } from '../../raster/raster-factory'
import { RasterBudgetError } from '../../raster/memory-budget'

describe('DrawingEngine structure', () => {
  it('merges atomically and keeps both layers when the result cannot be allocated', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000', '#00ff00']))
    t.engine.setActive('a-L2')
    t.failAllocation()
    expect(() => t.engine.merge()).toThrow(RasterAllocationError)
    expect(t.engine.list().map((l) => l.id)).toEqual(['a-L1', 'a-L2'])
    expect(t.rasters.live).toBe(2)
    t.engine.merge()
    expect(t.engine.list().map((l) => l.id)).toEqual(['a-L1'])
    expect(t.engine.activeLayerId()).toBe('a-L1')
    expect(t.rasters.live).toBe(1)
  })

  it('refuses to grow past the memory budget before allocating', async () => {
    // Opening needs four layer-sized buffers at its peak, growing needs
    // four too, so the project is opened over budget on purpose.
    const t = setup({ budget: 3.5 * W * H * 4 })
    const opening = t.engine.open(project('a', ['', '']), {
      allowOverBudget: true,
    })
    await expect(opening).resolves.toBe('opened')
    const count = t.rasters.fake.count()
    expect(() => t.engine.addLayer()).toThrow(RasterBudgetError)
    expect(t.rasters.fake.count()).toBe(count)
    expect(t.engine.list()).toHaveLength(2)
  })

  it('adding, duplicating and removing keep the raster count exact', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    t.engine.addLayer()
    t.engine.duplicate()
    expect(t.rasters.live).toBe(3)
    t.engine.removeLayer(t.engine.activeLayerId())
    expect(t.rasters.live).toBe(2)
    expect(t.engine.stats()).toMatchObject({
      live: 2,
      layers: 2,
      steadyBytes: 3 * W * H * 4,
    })
  })

  it('reports document and session changes on separate channels', async () => {
    const t = setup()
    await openNow(t, project('a', ['', '']))
    t.docEvents.length = 0
    t.sessionEvents.length = 0
    t.engine.setOpacity('a-L1', 0.4)
    t.engine.setActive('a-L1')
    t.engine.activeDocument!.updateMeta({ title: 'Renamed' })
    expect(t.docEvents).toEqual(['layer', 'meta'])
    expect(t.sessionEvents).toEqual(['active-layer'])
    expect(t.engine.activeDocument!.serialize().title).toBe('Renamed')
  })

  it('serialize keeps the saved form of the project', async () => {
    const t = setup()
    const data = project('a', ['#ff0000', ''])
    await openNow(t, data)
    const saved = t.engine.activeDocument!.serialize()
    expect(saved).toEqual({ ...data, dpi: 96 })
    t.engine.activeDocument!.updateMeta({ cloudId: 'c1' })
    expect(t.engine.activeDocument!.serialize()).toMatchObject({
      cloudId: 'c1',
    })
    t.engine.activeDocument!.updateMeta({ cloudId: null })
    expect('cloudId' in t.engine.activeDocument!.serialize()).toBe(false)
  })
  it('becomes a copy without touching pixels, history or session', async () => {
    const t = setup()
    await openNow(t, { ...project('a', ['#ff0000', '']), cloudId: 'remote' })
    stroke(t)
    const { layers } = t.engine.activeDocument!.serialize()
    const live = t.rasters.live
    t.engine.activeDocument!.becomeCopy('b', 'Project a copy')
    expect(t.engine.activeDocument!.serialize()).toMatchObject({
      id: 'b',
      title: 'Project a copy',
      layers,
    })
    expect(t.engine.activeDocument?.meta()).not.toHaveProperty('cloudId')
    expect(t.engine.canUndo()).toBe(true)
    expect(t.engine.session()).toBe(1)
    expect(t.engine.activeDocument!.integrity).toBe('ok')
    expect(t.rasters.live).toBe(live)
  })
})
