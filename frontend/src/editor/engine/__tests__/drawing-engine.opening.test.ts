import { describe, expect, it } from 'vitest'
import {
  H,
  W,
  openNow,
  pixels,
  project,
  setup,
  stroke,
  stateOf,
} from '../../test-support/engine-test-kit'
import { RasterAllocationError } from '../../raster/raster-factory'
import { RasterBudgetError } from '../../raster/memory-budget'
import { fakePng } from '../../test-support/fake-decoder'
import { flushPromises } from '../../test-support/scheduling'
import { blankDocument } from '../../document/drawing-document'

describe('DrawingEngine opening', () => {
  it('starts empty and opens a project', async () => {
    const t = setup()
    expect(stateOf(t.engine)).toBe('empty')
    expect(t.engine.session()).toBe(0)
    await expect(openNow(t, project('a', ['#ff0000', '']))).resolves.toBe(
      'opened',
    )
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.engine.session()).toBe(1)
    expect(t.engine.list().map((l) => l.id)).toEqual(['a-L1', 'a-L2'])
    expect(t.rasters.live).toBe(2)
    expect(t.sessionEvents).toContain('session')
  })

  it('gives each open a new session, even for the same project', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const first = t.engine.activeDocument!
    await openNow(t, project('a', ['']))
    expect(t.engine.session()).toBe(2)
    expect(first.session).toBe(1)
    t.engine.close(first)
    expect(t.rasters.live).toBe(1)
  })

  it('releases a superseded open synchronously and never commits it', async () => {
    const t = setup()
    const first = t.engine.open(project('a', ['#ff0000', '#00ff00']))
    expect(t.rasters.live).toBe(1)
    const second = t.engine.open(project('b', ['#0000ff']))
    // The older open's raster was freed before the newer one allocated.
    expect(t.rasters.live).toBe(1)
    // The older decode settles first; it must change nothing.
    t.decoder.resolve(0)
    await expect(first).resolves.toBe('superseded')
    expect(stateOf(t.engine)).toBe('opening')
    await t.decoder.drain()
    await expect(second).resolves.toBe('opened')
    expect(t.engine.activeDocument?.meta()?.id).toBe('b')
    expect(t.engine.session()).toBe(1)
    expect(t.rasters.live).toBe(1)
  })

  it('ignores a superseded open whose decode rejects late', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const first = t.engine.open(project('b', ['#ff0000']))
    const second = t.engine.open(project('c', ['#00ff00']))
    t.decoder.reject(0)
    await expect(first).resolves.toBe('superseded')
    await t.decoder.drain()
    await expect(second).resolves.toBe('opened')
    expect(t.engine.activeDocument?.meta()?.id).toBe('c')
  })

  it('cancelPendingOpen keeps the current document and stops the open for good', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    t.sessionEvents.length = 0
    const pending = t.engine.open(project('b', ['#ff0000']))
    t.engine.cancelPendingOpen()
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.rasters.live).toBe(1)
    // The decode finishing later must not bring the cancelled open back.
    t.decoder.resolve(0)
    await expect(pending).resolves.toBe('superseded')
    expect(t.engine.activeDocument?.meta()?.id).toBe('a')
    expect(t.engine.session()).toBe(1)
    expect(t.sessionEvents).not.toContain('session')
  })

  it('cancelPendingOpen also holds when the newer open then fails', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const older = t.engine.open(project('b', ['#ff0000']))
    t.engine.cancelPendingOpen()
    const newer = t.engine.open(project('c', ['#00ff00']))
    t.decoder.reject(1)
    await expect(newer).rejects.toThrow('Could not decode')
    t.decoder.resolve(0)
    await expect(older).resolves.toBe('superseded')
    expect(t.engine.activeDocument?.meta()?.id).toBe('a')
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.rasters.live).toBe(1)
  })

  it('cancelPendingOpen on an empty engine returns it to empty', async () => {
    const t = setup()
    const pending = t.engine.open(project('a', ['#ff0000']))
    t.engine.cancelPendingOpen()
    expect(stateOf(t.engine)).toBe('empty')
    expect(t.rasters.live).toBe(0)
    await t.decoder.drain()
    await expect(pending).resolves.toBe('superseded')
    expect(stateOf(t.engine)).toBe('empty')
  })

  it('keeps the previous document when an open fails', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    const before = pixels(t, 0)
    const pending = t.engine.open(project('b', ['#00ff00', '#0000ff']))
    t.decoder.resolve(0)
    await flushPromises()
    t.decoder.reject(0)
    await expect(pending).rejects.toThrow('Could not decode')
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.engine.activeDocument?.meta()?.id).toBe('a')
    expect(pixels(t, 0)).toBe(before)
    expect(t.rasters.live).toBe(1)
  })

  it('refuses an image that decodes to another size, but not in a resized copy', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    const other = project('b', ['', '#00ff00'])
    other.layers[1].png = fakePng(W + 1, H)
    const opening = t.engine.open(other)
    const refused = expect(opening).rejects.toThrow(
      'Could not decode a raster layer',
    )
    await t.decoder.drain()
    await refused
    expect(t.engine.activeDocument?.meta()?.id).toBe('a')
    expect(t.rasters.live).toBe(1)
    const copy = t.engine.open(other, { growth: true })
    await t.decoder.drain()
    await expect(copy).resolves.toBe('opened')
  })

  it('rejects an invalid project before allocating anything', async () => {
    const t = setup()
    const bad = { ...project('a', ['']), width: 0 }
    await expect(t.engine.open(bad)).rejects.toThrow()
    expect(stateOf(t.engine)).toBe('empty')
    expect(t.rasters.fake.count()).toBe(0)
  })

  it('releases decoded rasters when an allocation fails part way', async () => {
    const t = setup()
    t.failAllocation(2)
    const pending = t.engine.open(project('a', ['#ff0000', '#00ff00']))
    t.decoder.resolve(0)
    await expect(pending).rejects.toBeInstanceOf(RasterAllocationError)
    expect(t.rasters.live).toBe(0)
    expect(stateOf(t.engine)).toBe('empty')
  })

  it('refuses an over-budget open unless the user accepted it', async () => {
    const budget = 3 * W * H * 4
    const t = setup({ budget })
    const big = project('a', ['', '', ''])
    expect(t.engine.estimateOpen(big).over).toBe(true)
    await expect(t.engine.open(big)).rejects.toBeInstanceOf(RasterBudgetError)
    expect(t.rasters.fake.count()).toBe(0)
    await expect(
      t.engine.open(big, { growth: true, allowOverBudget: true }),
    ).rejects.toBeInstanceOf(RasterBudgetError)
    await expect(t.engine.open(big, { allowOverBudget: true })).resolves.toBe(
      'opened',
    )
  })

  it('a failed renderer rollback still releases the candidate and keeps the document', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    const kept = t.engine.activeDocument!.serialize()
    t.docEvents.length = 0
    t.sessionEvents.length = 0
    // Every draw to the screen fails, so attaching the new document and
    // re-attaching the old one both throw.
    t.display.ctx.failWrites = true
    const pending = t.engine.open(
      project('b', ['#00ff00', '#0000ff'], { width: 5, height: 4 }),
    )
    await t.decoder.drain()
    await expect(pending).rejects.toThrow('write failed')
    t.display.ctx.failWrites = false
    expect(t.rasters.live).toBe(1)
    expect(
      t.rasters.fake.created
        .slice(1)
        .every((c) => c.width === 0 || c.data.length === 0),
    ).toBe(true)
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.engine.session()).toBe(1)
    expect(t.engine.activeDocument!.serialize()).toEqual(kept)
    expect(t.docEvents).toEqual([])
    expect(t.sessionEvents).not.toContain('session')
    // The engine keeps working on the kept document.
    t.engine.setOpacity('a-L1', 0.5)
    expect(t.engine.list()[0].opacity).toBe(0.5)
  })

  it('a failed renderer attach with a working rollback shows the old document again', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    const pending = t.engine.open(
      project('b', ['#00ff00'], { width: 5, height: 4 }),
    )
    await flushPromises()
    // Fail only the first screen write: the new document's draw.
    const ctx = t.display.ctx as unknown as {
      clearRect: (...a: number[]) => void
    }
    const clear = ctx.clearRect.bind(ctx)
    let calls = 0
    ctx.clearRect = (...a: number[]) => {
      if (calls++ === 0) throw new Error('first draw failed')
      clear(...a)
    }
    t.decoder.resolve(0)
    await expect(pending).rejects.toThrow('first draw failed')
    expect(t.display.width).toBe(W)
    expect(t.display.height).toBe(H)
    expect(t.rasters.live).toBe(1)
  })

  it('whenIdle resolves once the open finishes', async () => {
    const t = setup()
    const pending = t.engine.open(project('a', ['#ff0000']))
    let idle = false
    void t.engine.whenIdle().then(() => (idle = true))
    await flushPromises()
    expect(idle).toBe(false)
    await t.decoder.drain()
    await pending
    await flushPromises()
    expect(idle).toBe(true)
  })
})

describe('new canvases', () => {
  const B = W * H * 4

  it('estimates a new canvas with the open project, allocating nothing', async () => {
    const t = setup({ budget: 5 * B })
    await openNow(t, project('a', ['']))
    const made = t.rasters.fake.count()
    // The open layer and display, plus a layer, display and one spare.
    const fits = t.engine.estimateNew({ width: W, height: H })
    expect(fits).toMatchObject({ peak: 5 * B, over: false })
    expect(fits).toEqual(
      t.rasters.estimate({
        kind: 'new',
        next: { width: W, height: H, layers: 1 },
      }),
    )
    expect(t.engine.estimateNew({ width: W + 1, height: H }).over).toBe(true)
    expect(t.rasters.fake.count()).toBe(made)
  })

  it('reports the swap once, and only for an open that happened', async () => {
    const t = setup({ budget: 8 * B })
    await openNow(t, project('a', ['']))
    const seen: (string | undefined)[] = []
    const onCommitted = () =>
      void seen.push(t.engine.activeDocument?.meta()?.id)
    const older = t.engine.open(project('b', ['#ff0000']), { onCommitted })
    t.engine.cancelPendingOpen()
    await t.decoder.drain()
    await expect(older).resolves.toBe('superseded')
    t.failAllocation()
    await expect(
      t.engine.open(project('c', ['']), { onCommitted }),
    ).rejects.toThrow(RasterAllocationError)
    expect(seen).toEqual([])
    await t.engine.open(project('d', ['']), { onCommitted })
    expect(seen).toEqual(['d'])
  })

  it('reports memory changes once per step, and none for a preview', async () => {
    const t = setup()
    let reports = 0
    t.engine.onMemoryChange = () => reports++
    await openNow(t, project('a', ['', '']))
    await flushPromises()
    const opened = reports
    expect(opened).toBeGreaterThan(0)
    const before = t.engine.estimateNew({ width: W, height: H })
    t.engine.preview(undefined, 4)
    await flushPromises()
    expect(reports).toBe(opened)
    expect(t.engine.estimateNew({ width: W, height: H })).toEqual(before)
    t.engine.removeLayer(t.engine.activeLayerId())
    await flushPromises()
    expect(reports).toBe(opened + 1)
    expect(t.engine.estimateNew({ width: W, height: H }).peak).toBe(
      before.peak - B,
    )
    t.engine.dispose()
    await flushPromises()
    expect(reports).toBe(opened + 1)
  })

  it('is refused by the engine alone, keeping the open document and history', async () => {
    const t = setup({ budget: 6 * B })
    await openNow(t, project('a', ['']))
    stroke(t)
    const live = t.rasters.live
    await expect(
      t.engine.open(blankDocument({ width: W * 2, height: H }), {
        growth: true,
        allowOverBudget: true,
      }),
    ).rejects.toThrow(RasterBudgetError)
    t.failAllocation()
    await expect(
      t.engine.open(blankDocument({ width: W, height: H }), { growth: true }),
    ).rejects.toThrow(RasterAllocationError)
    expect(t.engine.activeDocument?.meta()?.id).toBe('a')
    expect(t.engine.canUndo()).toBe(true)
    expect(t.rasters.live).toBe(live)
  })

  it.each(['#ffffff', '#123456', 'transparent'])(
    'start with a transparent layer on a %s background',
    async (background) => {
      const t = setup()
      await t.engine.open(blankDocument({ width: W, height: H, background }))
      expect(t.engine.activeDocument?.meta()?.background).toBe(background)
      const [layer] = t.rasters.fake.created
      expect(layer.data.every((v) => v === 0)).toBe(true)
    },
  )
})
