import { describe, expect, it, vi } from 'vitest'
import {
  openNow,
  pen,
  brush,
  pixels,
  project,
  setup,
  stroke,
} from '../../test-support/engine-test-kit'
import { BUSY_MESSAGE } from '../drawing-engine'

async function open(colors = ['#ff0000', '']) {
  const t = setup()
  await openNow(t, project('a', colors))
  t.scheduler.run()
  const document = t.engine.activeDocument!
  // The picture of the navigator, as the app asks for it after every change.
  const preview = () => t.engine.preview()
  preview()
  t.docEvents.length = t.sessionEvents.length = 0
  return { ...t, t, document, preview, meta: () => document.meta() }
}
const work = ({ engine, rasters }: Awaited<ReturnType<typeof open>>) => ({
  ...engine.stats(),
  allocations: rasters.fake.count(),
  layerEncodes: rasters.fake.created.reduce((sum, c) => sum + c.encodes, 0),
})
const undo = async (t: Awaited<ReturnType<typeof open>>) => {
  const running = t.engine.undo()
  await t.decoder.drain()
  await running
}
const redo = async (t: Awaited<ReturnType<typeof open>>) => {
  const running = t.engine.redo()
  await t.decoder.drain()
  await running
}

describe('changing resolution and background', () => {
  it('changes DPI without a redraw, preview, encode or raster', async () => {
    const t = await open()
    const before = work(t)
    const shown = t.preview()
    expect(t.engine.changeProperties({ dpi: 300 })).toBe(true)
    expect(t.meta().dpi).toBe(300)
    expect(t.scheduler.pending).toBe(0)
    expect(t.preview()).toBe(shown)
    expect(work(t)).toEqual(before)
    expect(t.docEvents).toEqual(['meta'])
    expect(t.sessionEvents).toEqual(['history'])
    await undo(t)
    expect(t.meta().dpi).toBe(96)
    await redo(t)
    expect(t.meta().dpi).toBe(300)
    expect(t.scheduler.pending).toBe(0)
    expect(work(t)).toEqual(before)
  })

  it('changes the background with one redraw and one preview', async () => {
    const t = await open()
    t.document.serialize()
    const step = (act: () => unknown) => {
      const before = work(t)
      act()
      expect(t.scheduler.pending).toBe(1)
      t.scheduler.run()
      t.preview()
      t.preview()
      t.document.serialize()
      const after = work(t)
      expect(after.frames - before.frames).toBe(1)
      expect(after.encodes - before.encodes).toBe(1)
      expect(after.live).toBe(before.live)
      // Only the picture of the navigator needs a canvas, which is released again.
      expect(after.allocations - before.allocations).toBe(1)
    }
    step(() => t.engine.changeProperties({ background: '#00ff00' }))
    expect(t.engine.pick(pen(1, 1))).toBe('#ff0000')
    t.engine.setVisibility(t.document.content.layers[0].id, false)
    expect(t.engine.pick(pen(1, 1))).toBe('#00ff00')
    t.scheduler.run()
    step(() => t.engine.changeProperties({ background: 'transparent' }))
    expect(t.display.classList.contains('alpha-grid')).toBe(true)
    await undo(t)
    t.scheduler.run()
    expect(t.display.classList.contains('alpha-grid')).toBe(false)
    expect(t.engine.pick(pen(1, 1))).toBe('#00ff00')
  })

  it('every layer keeps its canvas, version and encoded PNG', async () => {
    const t = await open()
    t.document.serialize()
    const kept = () =>
      t.document.content.layers.map(({ raster, version }) => ({
        raster,
        version,
        png: t.document.encodedLayers(),
      }))
    const before = kept()
    t.engine.changeProperties({ dpi: 72, background: '#123456' })
    expect(kept()).toEqual(before)
    kept().forEach(({ raster }, i) => expect(raster).toBe(before[i].raster))
    await undo(t)
    expect(kept()).toEqual(before)
  })

  it('does nothing for equal values, also with another letter case', async () => {
    const t = await open()
    t.engine.changeProperties({ background: '#abcdef' })
    t.scheduler.run()
    t.docEvents.length = t.sessionEvents.length = 0
    for (const same of [
      {},
      { dpi: 96 },
      { background: '#ABCDEF' as const },
      { dpi: 96, background: '#abcDEF' as const },
    ])
      expect(t.engine.changeProperties(same)).toBe(false)
    expect([t.docEvents, t.sessionEvents]).toEqual([[], []])
    expect(t.engine.steps()).toHaveLength(1)
    expect(t.scheduler.pending).toBe(0)
    expect(t.meta().background).toBe('#abcdef')
  })

  it('one change of both values is one step', async () => {
    const t = await open()
    t.engine.changeProperties({ dpi: 300, background: '#000000' })
    t.engine.changeProperties({ dpi: 300, background: '#ffffff' })
    expect(t.engine.steps()).toEqual([
      { kind: 'properties', dpi: 300, background: '#000000' },
      { kind: 'properties', background: '#ffffff' },
    ])
    await undo(t)
    expect(t.meta()).toMatchObject({ dpi: 300, background: '#000000' })
    await undo(t)
    expect(t.meta()).toMatchObject({ dpi: 96, background: '#ffffff' })
    expect(t.engine.canUndo()).toBe(false)
  })

  it('undo returns to a resolution outside the range of the field', async () => {
    const t = setup()
    await openNow(t, { ...project('a', ['']), dpi: 5000 })
    t.engine.changeProperties({ dpi: 300 })
    await t.engine.undo()
    expect(t.engine.activeDocument!.meta().dpi).toBe(5000)
  })

  it('strokes and property changes are undone in order', async () => {
    const t = await open()
    const states = [[pixels(t, 1), t.meta().dpi]]
    const note = () => states.push([pixels(t, 1), t.meta().dpi])
    stroke(t)
    note()
    t.engine.changeProperties({ dpi: 200 })
    note()
    stroke(t)
    t.engine.changeProperties({ dpi: 100 })
    expect(t.engine.steps().map(({ kind }) => kind)).toEqual([
      'stroke',
      'properties',
      'stroke',
      'properties',
    ])
    await undo(t)
    await undo(t)
    for (const state of [...states].reverse()) {
      expect([pixels(t, 1), t.meta().dpi]).toEqual(state)
      await undo(t)
    }
    expect(t.engine.canUndo()).toBe(false)
    for (const state of states.slice(1)) {
      await redo(t)
      expect([pixels(t, 1), t.meta().dpi]).toEqual(state)
    }
  })

  describe('layer changes between steps follow the table:', () => {
    const between = async (
      change: (t: Awaited<ReturnType<typeof open>>) => void,
    ) => {
      const t = await open()
      stroke(t)
      t.engine.changeProperties({ dpi: 300 })
      const id = t.engine.activeLayerId()
      change(t)
      const layer = () => t.engine.list().find((each) => each.id === id)
      return { t, layer, id }
    }
    const undoBoth = async (t: Awaited<ReturnType<typeof open>>) => {
      await undo(t)
      expect(t.meta().dpi).toBe(96)
      await undo(t)
      expect(t.engine.canUndo()).toBe(false)
    }

    it('an added layer stays', async () => {
      const { t } = await between(({ engine }) => engine.addLayer())
      await undoBoth(t)
      expect(t.engine.list()).toHaveLength(3)
    })
    it('a duplicate keeps what it holds', async () => {
      const { t } = await between(({ engine }) => engine.duplicate())
      const copy = pixels(t.t, 2)
      const blank = pixels((await open()).t, 1)
      expect(copy).not.toBe(blank)
      await undoBoth(t)
      expect(pixels(t.t, 2)).toBe(copy)
      expect(pixels(t.t, 1)).toBe(blank)
    })
    it('a new order stays', async () => {
      const { t, id } = await between(({ engine }) => engine.reorder(0))
      await undoBoth(t)
      expect(t.engine.list()[0].id).toBe(id)
    })
    it('layer properties stay, and a lock does not hold up undo', async () => {
      const { t, layer, id } = await between(({ engine }) => {
        const active = engine.activeLayerId()
        engine.rename(active, 'Sky')
        engine.setVisibility(active, false)
        engine.setOpacity(active, 0.5)
        engine.edit({ locked: true, blend: 'multiply' })
      })
      await undoBoth(t)
      expect(layer()).toEqual({
        id,
        name: 'Sky',
        visible: false,
        opacity: 0.5,
        locked: true,
        blend: 'multiply',
      })
    })
    it('deleting a layer removes all steps', async () => {
      const { t } = await between(({ engine }) =>
        engine.removeLayer(engine.activeLayerId()),
      )
      expect(t.engine.canUndo()).toBe(false)
      expect(t.meta().dpi).toBe(300)
    })
    it('merging layers removes all steps', async () => {
      const { t } = await between(({ engine }) => engine.merge())
      expect(t.engine.canUndo()).toBe(false)
      expect(t.meta().dpi).toBe(300)
    })
    it('title and cloud link are not touched by undo', async () => {
      const { t } = await between(({ document }) =>
        document.updateMeta({ title: 'Renamed', cloudId: 'cloud' }),
      )
      await undoBoth(t)
      expect(t.meta()).toMatchObject({ title: 'Renamed', cloudId: 'cloud' })
    })
  })

  it('is refused while drawing, opening and restoring', async () => {
    const t = await open()
    const refused = () => {
      expect(() => t.engine.changeProperties({ dpi: 300 })).toThrow(
        BUSY_MESSAGE,
      )
      expect(t.meta().dpi).toBe(96)
    }
    expect(t.engine.begin(pen(2, 2), brush)).toBe(true)
    refused()
    t.engine.end()
    const opening = t.engine.open(project('b', ['#00ff00']))
    refused()
    t.engine.cancelPendingOpen()
    await t.decoder.drain()
    await opening
    // The first layer has a picture, so its undo waits for the decoder.
    t.engine.setActive('a-L1')
    stroke(t)
    const undoing = t.engine.undo()
    refused()
    await t.decoder.drain()
    await undoing
    expect(t.engine.changeProperties({ dpi: 300 })).toBe(true)
  })

  it('refuses invalid values and changes nothing', async () => {
    const t = await open()
    for (const wrong of [
      { dpi: 0 },
      { dpi: -1 },
      { dpi: NaN },
      { dpi: Infinity },
      { background: '#fff' as const },
      { dpi: 300, background: 'red' as never },
    ])
      expect(() => t.engine.changeProperties(wrong)).toThrow()
    expect(t.meta()).toMatchObject({ dpi: 96, background: '#ffffff' })
    expect(t.engine.canUndo()).toBe(false)
    expect(t.docEvents).toEqual([])
  })

  it('a listener that throws leaves a complete change and tells the others', async () => {
    const t = await open()
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Error('A listener failed')
    t.engine.onDocumentChange = () => {
      expect(t.meta().dpi).toBe(300)
      expect(t.engine.canUndo()).toBe(true)
      throw failure
    }
    try {
      expect(t.engine.changeProperties({ dpi: 300 })).toBe(true)
      expect(t.sessionEvents).toEqual(['history'])
      expect(reported).toHaveBeenCalledWith(failure)
    } finally {
      reported.mockRestore()
    }
    t.engine.onDocumentChange = null
    await undo(t)
    expect(t.meta().dpi).toBe(96)
  })
})
