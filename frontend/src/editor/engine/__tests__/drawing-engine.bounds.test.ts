import { describe, expect, it } from 'vitest'
import { reversed } from '../../document/canvas-bounds'
import { BLEND_MODES, MAX_LAYERS } from '../../document/drawing-document'
import type { Rect } from '../../geometry'
import { rasterBytes, RasterBudgetError } from '../../raster/memory-budget'
import { compositeRegion } from '../../rendering/compositor'
import {
  brush,
  H,
  openNow,
  pen,
  project,
  fillWithNumbers,
  setup,
  stroke,
  W,
  type EngineSetup,
} from '../../test-support/engine-test-kit'
import {
  ReferenceDocument,
  stateOfDocument,
} from '../../test-support/reference-document'
import {
  asContext,
  pixelCanvas,
  type PixelCanvas,
} from '../../test-support/pixel-canvas'
import { seeded } from '../../test-support/seeded-random'
import { BUSY_MESSAGE } from '../drawing-engine'

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
})
const GROWN = rect(-2, -1, W + 5, H + 3)
const CROPPED = rect(2, 1, 4, 3)
const MIXED = rect(3, -2, W, H - 1)
const canvasBytes = rasterBytes(W, H)

const content = (t: EngineSetup) => t.engine.activeDocument!.content
const state = (t: EngineSetup) => stateOfDocument(content(t))
async function undo(t: EngineSetup) {
  const running = t.engine.undo()
  await t.decoder.drain()
  await running
}
async function redo(t: EngineSetup) {
  const running = t.engine.redo()
  await t.decoder.drain()
  await running
}
async function open(
  colors = ['#ff0000', '', '#00ff00'],
  options: Parameters<typeof setup>[0] = {},
) {
  const t = setup(options)
  await openNow(t, project('a', colors))
  // Different pixels everywhere, so a wrong position is noticed.
  content(t).layers.forEach((layer, n) => {
    if (!colors[n]) return
    fillWithNumbers(layer, n)
  })
  t.scheduler.run()
  t.docEvents.length = t.sessionEvents.length = 0
  return t
}

describe('changing the canvas bounds', () => {
  it('changes all layers, also hidden and locked ones, and keeps their properties', async () => {
    const t = await open()
    const [first, second, third] = t.engine.list().map(({ id }) => id)
    t.engine.setActive(first)
    t.engine.edit({ locked: true })
    t.engine.setVisibility(third, false)
    t.engine.setOpacity(second, 0.5)
    t.engine.setActive(second)
    const before = t.engine.list()
    const meta = t.engine.activeDocument!.meta()
    const reference = new ReferenceDocument(state(t))
    expect(t.engine.changeBounds(CROPPED, 'crop')).toBe(true)
    reference.changeBounds(CROPPED)
    expect(state(t)).toEqual(reference.state)
    expect(t.engine.list()).toEqual(before)
    expect(t.engine.activeLayerId()).toBe(second)
    expect(t.engine.activeDocument!.meta()).toEqual({
      ...meta,
      width: CROPPED.width,
      height: CROPPED.height,
    })
    expect(t.engine.steps()).toEqual([
      { kind: 'crop', to: { width: CROPPED.width, height: CROPPED.height } },
    ])
  })

  it('equals the expected picture for grown, shrunk and mixed bounds', async () => {
    for (const bounds of [GROWN, CROPPED, MIXED]) {
      const t = await open()
      const reference = new ReferenceDocument(state(t))
      t.engine.changeBounds(bounds, 'resize')
      reference.changeBounds(bounds)
      expect(state(t)).toEqual(reference.state)
      await undo(t)
      reference.undo()
      expect(state(t)).toEqual(reference.state)
      await redo(t)
      reference.redo()
      expect(state(t)).toEqual(reference.state)
    }
  })

  it('copies only the painted part of each layer', async () => {
    const t = await open(['#ff0000', '', ''])
    const doc = content(t)
    const area = rect(1, 2, 3, 2)
    doc.markPixels(doc.layers[2].id, area)
    t.engine.changeBounds(GROWN, 'resize')
    const copies = doc.layers.map(({ raster }) =>
      (raster.canvas as unknown as PixelCanvas).ctx.calls.filter((call) =>
        call.startsWith('drawImage'),
      ),
    )
    expect(copies).toEqual([
      [`drawImage 0,0,${W},${H} 2,1,${W},${H}`],
      [],
      ['drawImage 1,2,3,2 3,3,3,2'],
    ])
  })

  it('does nothing for unchanged bounds', async () => {
    const t = await open()
    const allocated = t.rasters.fake.count()
    expect(t.engine.changeBounds(rect(0, 0, W, H), 'resize')).toBe(false)
    expect(t.engine.canUndo()).toBe(false)
    expect(t.rasters.fake.count()).toBe(allocated)
    expect([t.docEvents, t.sessionEvents, t.scheduler.pending]).toEqual([
      [],
      [],
      0,
    ])
  })

  it('refuses invalid bounds before any work', async () => {
    const t = await open()
    const allocated = t.rasters.fake.count()
    for (const wrong of [
      rect(0, 0, 0, 5),
      rect(W, 0, 5, 5),
      rect(0.5, 0, 5, 5),
    ])
      expect(() => t.engine.changeBounds(wrong, 'crop')).toThrow()
    expect(t.rasters.fake.count()).toBe(allocated)
    expect(t.engine.canUndo()).toBe(false)
  })

  it('is refused while drawing, opening and restoring', async () => {
    const t = await open(['#ff0000'])
    const refused = () => {
      expect(() => t.engine.changeBounds(CROPPED, 'crop')).toThrow(BUSY_MESSAGE)
      expect(content(t).meta.width).toBe(W)
    }
    expect(t.engine.begin(pen(2, 2), brush)).toBe(true)
    refused()
    t.engine.end()
    const opening = t.engine.open(project('b', ['#00ff00']))
    refused()
    t.engine.cancelPendingOpen()
    await t.decoder.drain()
    await opening
    const undoing = t.engine.undo()
    refused()
    await t.decoder.drain()
    await undoing
    expect(t.engine.changeBounds(CROPPED, 'crop')).toBe(true)
  })

  it('draws the layers once when the canvas grows, and not when it shrinks', async () => {
    const t = await open()
    const drawn = async (act: () => unknown) => {
      const before = t.engine.stats().compositedPixels
      await act()
      t.scheduler.run()
      return t.engine.stats().compositedPixels - before
    }
    const all = 3 * GROWN.width * GROWN.height
    expect(await drawn(() => t.engine.changeBounds(GROWN, 'resize'))).toBe(all)
    expect(await drawn(() => undo(t))).toBe(0)
    expect(await drawn(() => redo(t))).toBe(all)
  })

  it('tells of the change once it is complete', async () => {
    const t = await open()
    const seen: unknown[] = []
    t.engine.onDocumentChange = (change) =>
      seen.push([change, content(t).meta.width, t.engine.canUndo()])
    t.engine.changeBounds(MIXED, 'resize')
    expect(seen).toEqual([[{ kind: 'bounds', bounds: MIXED }, W, true]])
    expect(t.sessionEvents).toEqual(['history'])
    await undo(t)
    expect(seen[1]).toEqual([
      { kind: 'bounds', bounds: reversed({ width: W, height: H }, MIXED) },
      W,
      false,
    ])
  })

  it('stays exact over 50 rounds', async () => {
    const t = await open()
    const before = state(t)
    t.engine.changeBounds(MIXED, 'resize')
    const after = state(t)
    const bytes = t.rasters.liveBytes
    for (let round = 0; round < 50; round++) {
      await undo(t)
      expect(state(t)).toEqual(before)
      await redo(t)
      expect(state(t)).toEqual(after)
      expect(t.rasters.liveBytes).toBe(bytes)
    }
  })
})

describe('memory of a bounds change', () => {
  // The most that was in use at once, with every display.
  function watchPeak(t: EngineSetup) {
    const report = t.rasters.onChange
    let peak = 0
    t.rasters.onChange = () => {
      peak = Math.max(peak, t.rasters.liveBytes + t.rasters.displayBytes)
      report?.()
    }
    return async (act: () => unknown) => {
      peak = 0
      await act()
      return peak
    }
  }

  it('the highest counted bytes are the calculated ones', async () => {
    for (const bounds of [GROWN, CROPPED, MIXED]) {
      const t = await open()
      const during = watchPeak(t)
      const estimate = t.engine.estimateBounds(bounds)
      const highest = [
        await during(() => t.engine.changeBounds(bounds, 'resize')),
        t.engine.stats().peakBytes,
        await during(() => undo(t)),
        t.engine.stats().peakBytes,
        await during(() => redo(t)),
        t.engine.stats().peakBytes,
      ]
      // The first figure covers the undo too, which may need more.
      expect(estimate.peak).toBe(Math.max(highest[0], highest[2]))
      expect(highest[1]).toBe(estimate.peak)
      expect(highest[2]).toBe(highest[3])
      expect(highest[4]).toBe(highest[5])
    }
  })

  it('the calculated bytes hold beside another document too', async () => {
    const t = await open()
    const first = t.engine.activeDocument!
    await openNow(t, project('b', [''], { width: 20, height: 20 }))
    t.engine.show(first)
    // The display of the largest document is always counted, shown or not.
    const missing = rasterBytes(20, 20) - canvasBytes
    const during = watchPeak(t)
    const estimate = t.engine.estimateBounds(CROPPED)
    const change = await during(() => t.engine.changeBounds(CROPPED, 'crop'))
    const back = await during(() => undo(t))
    expect(t.engine.stats().peakBytes).toBe(
      back + rasterBytes(20, 20) - rasterBytes(CROPPED.width, CROPPED.height),
    )
    expect(estimate.peak).toBe(t.engine.stats().peakBytes)
    expect(change + missing).toBeLessThan(estimate.peak)
  })

  it('growing eight layers and undoing it fits the same budget', async () => {
    const colors = Array.from({ length: 8 }, (_, i) => `#0000${i}0`)
    const grown = rect(0, 0, 2 * W, 2 * H)
    const budget = (8 + 1) * canvasBytes + (8 + 1) * 4 * canvasBytes
    const t = await open(colors, { budget })
    const before = state(t)
    expect(t.engine.changeBounds(grown, 'resize')).toBe(true)
    await undo(t)
    expect(state(t)).toEqual(before)
    const small = await open(colors, { budget: budget - 1 })
    expect(() => small.engine.changeBounds(grown, 'resize')).toThrow(
      RasterBudgetError,
    )
  })

  it('a copy with pixels in the added area makes undo need more', async () => {
    const budget = 100 * canvasBytes
    const t = await open([''], { budget })
    t.engine.changeBounds(rect(0, 0, 3 * W, H), 'resize')
    t.engine.begin(pen(2 * W, 2), brush)
    t.engine.end()
    t.engine.duplicate()
    await undo(t)
    const before = state(t)
    const first = t.engine.activeDocument!

    // Another document leaves room for the smaller canvas of two layers, but not for
    // what the copy has beside it.
    const { width, height } = content(t).layers[1].painted!
    const need = 3 * canvasBytes + rasterBytes(width, height)
    const free = budget - t.rasters.liveBytes
    const column = Math.floor((free - need) / rasterBytes(4, 2)) + 1
    await openNow(t, project('b', [''], { width: 4, height: column }), {
      allowOverBudget: true,
    })
    const other = t.engine.activeDocument!
    t.engine.show(first)
    await expect(t.engine.undo()).rejects.toThrow(RasterBudgetError)
    expect(state(t)).toEqual(before)
    expect(t.engine.steps()).toEqual([
      { kind: 'resize', to: { width: 3 * W, height: H } },
    ])

    // New steps go on top of it.
    t.engine.changeProperties({ dpi: 300 })
    await undo(t)
    await expect(t.engine.undo()).rejects.toThrow(RasterBudgetError)
    expect(t.engine.steps()).toHaveLength(1)

    t.engine.close(other)
    await undo(t)
    expect(content(t).meta.width).toBe(W)
    await redo(t)
    expect(state(t)).toEqual(before)
  })

  it('a brush that fails while writing marks the whole layer until its pixels are back', async () => {
    const t = await open([''])
    const painted = () => content(t).layers[0].painted
    expect(painted()).toBeNull()
    t.engine.begin(pen(1, 1), { ...brush, size: 1 })
    t.engine.end()
    const area = painted()
    expect(area).not.toEqual(rect(0, 0, W, H))
    t.engine.setRasterBrush({
      paint() {
        throw new Error('Out of memory')
      },
    } as never)
    t.engine.begin(pen(2, 2), { ...brush, spacing: 18 })
    expect(painted()).toEqual(rect(0, 0, W, H))
    await t.decoder.drain()
    await t.engine.whenIdle()
    expect(painted()).toEqual(area)
  })

  it('every accepted random change can be undone at once', async () => {
    const random = seeded(23)
    const whole = (low: number, high: number) =>
      low + Math.floor(random() * (high - low + 1))
    let refused = 0
    for (let i = 0; i < 150; i++) {
      const colors = Array.from({ length: whole(1, 4) }, () =>
        random() < 0.3 ? '' : '#336699',
      )
      const t = await open(colors, { budget: canvasBytes * whole(6, 30) })
      const width = whole(1, 20)
      const height = whole(1, 14)
      const bounds = rect(
        whole(1 - width, W - 1),
        whole(1 - height, H - 1),
        width,
        height,
      )
      const before = state(t)
      try {
        if (!t.engine.changeBounds(bounds, 'resize')) continue
      } catch (error) {
        expect(error).toBeInstanceOf(RasterBudgetError)
        refused++
        expect(state(t)).toEqual(before)
        continue
      }
      await undo(t)
      expect(state(t)).toEqual(before)
    }
    expect(refused).toBeGreaterThan(5)
    expect(refused).toBeLessThan(145)
  })
})

describe('history with bounds changes', () => {
  it('undoes and redoes strokes, bounds and property changes in order', async () => {
    const t = await open()
    const states = [state(t)]
    const acts = [
      () => stroke(t),
      () => t.engine.changeBounds(CROPPED, 'crop'),
      () => t.engine.changeProperties({ dpi: 300 }),
      () => {
        t.engine.begin(pen(1, 1), brush)
        t.engine.end()
      },
      () => t.engine.changeBounds(GROWN, 'resize'),
      () => t.engine.changeProperties({ background: 'transparent' }),
    ]
    for (const act of acts) {
      act()
      states.push(state(t))
    }
    expect(t.engine.steps().map(({ kind }) => kind)).toEqual([
      'stroke',
      'crop',
      'properties',
      'stroke',
      'resize',
      'properties',
    ])
    for (const expected of [...states].reverse().slice(1)) {
      await undo(t)
      expect(state(t)).toEqual(expected)
    }
    for (const expected of states.slice(1)) {
      await redo(t)
      expect(state(t)).toEqual(expected)
    }
  })

  it('a duplicate made between undo and redo keeps all pixels', async () => {
    const t = await open(['#ff0000'])
    const reference = new ReferenceDocument(state(t))
    t.engine.changeBounds(CROPPED, 'crop')
    reference.changeBounds(CROPPED)
    await undo(t)
    reference.undo()
    t.engine.duplicate()
    reference.insert(t.engine.list()[1], 1, 'a-L1')
    for (const back of [false, true, false, true]) {
      await (back ? undo(t) : redo(t))
      if (back) reference.undo()
      else reference.redo()
      expect(state(t)).toEqual(reference.state)
    }
  })

  it('a layer added after a crop has nothing outside it', async () => {
    const t = await open(['#ff0000'])
    t.engine.changeBounds(CROPPED, 'crop')
    t.engine.addLayer()
    await undo(t)
    expect(state(t).layers[1].pixels.every((value) => !value)).toBe(true)
    expect(content(t).layers[1].painted).toBeNull()
  })

  it('the thirteenth step, a new step, deleting, merging and closing release cut pixels', async () => {
    const layersOnly = (t: EngineSetup) => {
      const { width, height } = content(t).meta
      return content(t).layers.length * rasterBytes(width, height)
    }
    const kept = (t: EngineSetup) => t.rasters.liveBytes - layersOnly(t)
    const cropped = async () => {
      const t = await open()
      t.engine.changeBounds(CROPPED, 'crop')
      expect(kept(t)).toBe(2 * (canvasBytes - rasterBytes(4, 3)))
      return t
    }
    const limit = await cropped()
    for (let i = 0; i < 11; i++) limit.engine.changeProperties({ dpi: 100 + i })
    expect(kept(limit)).toBeGreaterThan(0)
    limit.engine.changeProperties({ dpi: 200 })
    expect(kept(limit)).toBe(0)

    const newer = await open([''])
    newer.engine.changeBounds(GROWN, 'resize')
    newer.engine.duplicate()
    stroke(newer)
    await undo(newer)
    stroke(newer)
    newer.engine.duplicate()
    await undo(newer)
    await undo(newer)
    expect(kept(newer)).toBeGreaterThanOrEqual(0)
    newer.engine.changeProperties({ dpi: 200 })
    expect(kept(newer)).toBe(0)

    const deleted = await cropped()
    deleted.engine.removeLayer(deleted.engine.activeLayerId())
    expect(kept(deleted)).toBe(0)

    const merged = await cropped()
    merged.engine.merge()
    expect(kept(merged)).toBe(0)

    const closed = await cropped()
    closed.engine.close(closed.engine.activeDocument!)
    expect(closed.rasters.liveBytes).toBe(0)

    const disposed = await cropped()
    disposed.engine.dispose()
    expect(disposed.rasters.liveBytes).toBe(0)
  })

  it('redo stays after a refused or failed change', async () => {
    const t = await open(['#ff0000'])
    t.engine.changeBounds(CROPPED, 'crop')
    await undo(t)
    const huge = rect(0, 0, 4096, 4096)
    expect(() => t.engine.changeBounds(huge, 'resize')).toThrow(
      RasterBudgetError,
    )
    expect(t.engine.canRedo()).toBe(true)
    t.failAllocation(1)
    expect(() => t.engine.changeBounds(GROWN, 'resize')).toThrow()
    expect(t.engine.canRedo()).toBe(true)
    await redo(t)
    expect(content(t).meta.width).toBe(CROPPED.width)
  })
})

describe('against the reference model', () => {
  const same = (t: EngineSetup, reference: ReferenceDocument) => {
    const actual = state(t)
    // Much faster than comparing arrays of pixels as values.
    const brief = ({ layers, ...rest }: typeof actual) => ({
      ...rest,
      layers: layers.map(({ pixels, ...info }) => ({
        ...info,
        pixels: Buffer.from(pixels).toString('base64'),
      })),
    })
    expect(brief(actual)).toEqual(brief(reference.state))
    const kinds = t.engine
      .steps()
      .map(({ kind }) =>
        kind === 'resize' || kind === 'crop' ? 'bounds' : kind,
      )
    expect(kinds).toEqual(reference.undoKinds)
    expect(t.engine.canRedo()).toBe(reference.redoKinds.length > 0)
    for (const { painted, raster } of content(t).layers) {
      const { width, data } = raster.canvas as unknown as PixelCanvas
      for (let i = 3; i < data.length; i += 4) {
        if (!data[i]) continue
        const [x, y] = [((i - 3) / 4) % width, Math.floor((i - 3) / 4 / width)]
        const inside =
          painted &&
          x >= painted.x &&
          y >= painted.y &&
          x < painted.x + painted.width &&
          y < painted.y + painted.height
        if (!inside) expect.fail(`A pixel at ${x}, ${y} is not in the area`)
      }
    }
  }

  const samePicture = (t: EngineSetup) => {
    t.scheduler.run()
    const { meta, layers } = content(t)
    const whole = rect(0, 0, meta.width, meta.height)
    const expected = pixelCanvas(meta.width, meta.height)
    compositeRegion(asContext(expected.ctx), layers, meta.background, whole)
    expect(
      Buffer.compare(Buffer.from(t.display.data), Buffer.from(expected.data)),
    ).toBe(0)
  }

  async function run(seed: number, operations: number) {
    const random = seeded(seed)
    const whole = (low: number, high: number) =>
      low + Math.floor(random() * (high - low + 1))
    const pick = <T>(from: readonly T[]) => from[whole(0, from.length - 1)]
    const t = await open(['#ff0000', ''])
    const { engine } = t
    // The pixels were set behind its back, so the screen is drawn again.
    for (const visible of [false, true])
      engine.setVisibility(engine.list()[0].id, visible)
    const reference = new ReferenceDocument(state(t))
    const active = () =>
      engine.list().find((l) => l.id === engine.activeLayerId())!
    const indexOf = (id: string) => engine.list().findIndex((l) => l.id === id)
    const pixelsOf = (id: string) =>
      state(t).layers.find((layer) => layer.id === id)!.pixels
    const operation: Record<string, () => unknown> = {
      stroke() {
        const { id } = active()
        const { width, height } = content(t).meta
        const at = () => pen(whole(-3, width + 3), whole(-3, height + 3))
        const settings = {
          ...brush,
          size: whole(1, 5),
          opacity: whole(20, 100),
          eraser: random() < 0.2,
        }
        t.docEvents.length = 0
        if (!engine.begin(at(), settings)) return
        engine.move(at())
        engine.end()
        // A stroke beside the canvas is no step.
        if (t.docEvents.includes('pixels')) reference.stroke(id, pixelsOf(id))
      },
      bounds() {
        const { width, height } = content(t).meta
        const next = { width: whole(1, 14), height: whole(1, 11) }
        const bounds = rect(
          whole(1 - next.width, width - 1),
          whole(1 - next.height, height - 1),
          next.width,
          next.height,
        )
        if (engine.changeBounds(bounds, pick(['resize', 'crop'])))
          reference.changeBounds(bounds)
      },
      properties() {
        const next = {
          dpi: whole(70, 74),
          background: pick(['transparent', '#ffffff', '#102030'] as const),
        }
        if (engine.changeProperties(next)) reference.changeProperties(next)
      },
      async undo() {
        await undo(t)
        reference.undo()
      },
      async redo() {
        await redo(t)
        reference.redo()
      },
      add() {
        if (engine.list().length >= Math.min(6, MAX_LAYERS)) return
        engine.addLayer()
        reference.insert(active(), indexOf(active().id))
      },
      duplicate() {
        if (engine.list().length >= 6) return
        const { id } = active()
        engine.duplicate()
        reference.insert(active(), indexOf(active().id), id)
      },
      remove() {
        const { id, locked } = active()
        if (locked || engine.list().length === 1) return
        engine.removeLayer(id)
        reference.remove(id)
      },
      merge() {
        const { id } = active()
        const lower = engine.list()[indexOf(id) - 1]
        try {
          engine.merge()
        } catch {
          return
        }
        reference.merge(id, lower.id, pixelsOf(lower.id))
      },
      reorder() {
        const index = whole(0, engine.list().length - 1)
        engine.reorder(index)
        reference.reorder(active().id, index)
      },
      edit() {
        const { id } = active()
        const patch = {
          visible: random() < 0.8,
          opacity: whole(0, 10) / 10,
          locked: random() < 0.2,
          blend: random() < 0.7 ? 'source-over' : pick(BLEND_MODES),
        } as const
        engine.setVisibility(id, patch.visible)
        engine.setOpacity(id, patch.opacity)
        engine.edit({ locked: patch.locked, blend: patch.blend })
        reference.edit(id, patch)
      },
      choose: () => engine.setActive(pick(engine.list()).id),
    }
    const often = [
      'stroke',
      'stroke',
      'bounds',
      'bounds',
      'undo',
      'undo',
      'redo',
    ]
    const seldom = Object.keys(operation).filter(
      (name) => !['remove', 'merge'].includes(name),
    )
    const taken: string[] = []
    for (let i = 0; i < operations; i++) {
      const luck = random()
      const name =
        luck < 0.6
          ? pick(often)
          : luck < 0.96
            ? pick(seldom)
            : pick(['remove', 'merge'])
      taken.push(name)
      try {
        await operation[name]()
        same(t, reference)
        // Not after each step, because a change can also come before the redraw.
        if (i % 2) samePicture(t)
      } catch (error) {
        throw new Error(`Sequence ${seed}: ${taken.join(', ')}`, {
          cause: error,
        })
      }
    }
    return taken
  }

  it('a random sequence equals the reference model', async () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 200; seed++)
      for (const name of await run(seed, 40)) seen.add(name)
    expect(seen.size).toBe(12)
  }, 60_000)
})
