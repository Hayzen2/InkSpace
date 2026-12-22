import { describe, expect, it } from 'vitest'
import { BUSY_MESSAGE, NO_DOCUMENT_MESSAGE } from '../drawing-engine'
import {
  H,
  W,
  brush,
  openNow,
  pen,
  pixels,
  project,
  setup,
  stroke,
} from '../../test-support/engine-test-kit'
import { RasterAllocationError } from '../../raster/raster-factory'
import { RasterBudgetError } from '../../raster/memory-budget'
import { flushPromises } from '../../test-support/scheduling'
import { registerImage } from '../../test-support/fake-decoder'
import { validateBaselineDocument } from '../../fixtures/baseline-validate'
import {
  blankDocument,
  type DrawingDocument,
} from '../../document/drawing-document'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'

describe('DrawingEngine opening', () => {
  it('starts empty and opens a project', async () => {
    const t = setup()
    expect(t.engine.state()).toBe('empty')
    expect(t.engine.session()).toBe(0)
    await expect(openNow(t, project('a', ['#ff0000', '']))).resolves.toBe(
      'opened',
    )
    expect(t.engine.state()).toBe('idle')
    expect(t.engine.session()).toBe(1)
    expect(t.engine.list().map((l) => l.id)).toEqual(['a-L1', 'a-L2'])
    expect(t.rasters.live).toBe(2)
    expect(t.sessionEvents).toContain('session')
  })

  it('gives each open a new session, even for the same project', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    await openNow(t, project('a', ['']))
    expect(t.engine.session()).toBe(2)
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
    expect(t.engine.state()).toBe('opening')
    await t.decoder.drain()
    await expect(second).resolves.toBe('opened')
    expect(t.engine.meta()?.id).toBe('b')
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
    expect(t.engine.meta()?.id).toBe('c')
  })

  it('cancelPendingOpen keeps the current document and stops the open for good', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    t.sessionEvents.length = 0
    const pending = t.engine.open(project('b', ['#ff0000']))
    t.engine.cancelPendingOpen()
    expect(t.engine.state()).toBe('idle')
    expect(t.rasters.live).toBe(1)
    // The decode finishing later must not bring the cancelled open back.
    t.decoder.resolve(0)
    await expect(pending).resolves.toBe('superseded')
    expect(t.engine.meta()?.id).toBe('a')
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
    expect(t.engine.meta()?.id).toBe('a')
    expect(t.engine.state()).toBe('idle')
    expect(t.rasters.live).toBe(1)
  })

  it('cancelPendingOpen on an empty engine returns it to empty', async () => {
    const t = setup()
    const pending = t.engine.open(project('a', ['#ff0000']))
    t.engine.cancelPendingOpen()
    expect(t.engine.state()).toBe('empty')
    expect(t.rasters.live).toBe(0)
    await t.decoder.drain()
    await expect(pending).resolves.toBe('superseded')
    expect(t.engine.state()).toBe('empty')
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
    expect(t.engine.state()).toBe('idle')
    expect(t.engine.meta()?.id).toBe('a')
    expect(pixels(t, 0)).toBe(before)
    expect(t.rasters.live).toBe(1)
  })

  it('rejects an invalid project before allocating anything', async () => {
    const t = setup()
    const bad = { ...project('a', ['']), width: 0 }
    await expect(t.engine.open(bad)).rejects.toThrow()
    expect(t.engine.state()).toBe('empty')
    expect(t.rasters.fake.count()).toBe(0)
  })

  it('releases decoded rasters when an allocation fails part way', async () => {
    const t = setup()
    t.failAllocation(2)
    const pending = t.engine.open(project('a', ['#ff0000', '#00ff00']))
    t.decoder.resolve(0)
    await expect(pending).rejects.toBeInstanceOf(RasterAllocationError)
    expect(t.rasters.live).toBe(0)
    expect(t.engine.state()).toBe('empty')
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
    const kept = t.engine.serialize()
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
    expect(t.engine.state()).toBe('idle')
    expect(t.engine.session()).toBe(1)
    expect(t.engine.serialize()).toEqual(kept)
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

describe('DrawingEngine lifecycle guards', () => {
  it('refuses editing with no document and ignores harmless calls', async () => {
    const t = setup()
    expect(() => t.engine.addLayer()).toThrow(NO_DOCUMENT_MESSAGE)
    expect(() => t.engine.serialize()).toThrow(NO_DOCUMENT_MESSAGE)
    expect(t.engine.setActive('x')).toBe(false)
    expect(t.engine.begin(pen(1, 1), brush)).toBe(false)
    await expect(t.engine.undo()).resolves.toBeUndefined()
    expect(t.engine.preview()).toBeUndefined()
  })

  it('refuses structural edits while opening but still serializes the current document', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const pending = t.engine.open(project('b', ['#ff0000']))
    expect(() => t.engine.addLayer()).toThrow(BUSY_MESSAGE)
    expect(() => t.engine.setOpacity('a-L1', 0.2)).toThrow(BUSY_MESSAGE)
    expect(t.engine.serialize().id).toBe('a')
    await t.decoder.drain()
    await pending
  })

  it('refuses structural edits during a stroke but allows property edits', async () => {
    const t = setup()
    await openNow(t, project('a', ['', '']))
    expect(t.engine.begin(pen(2, 2), brush)).toBe(true)
    expect(t.engine.state()).toBe('drawing')
    expect(() => t.engine.addLayer()).toThrow(BUSY_MESSAGE)
    expect(() => t.engine.serialize()).toThrow(BUSY_MESSAGE)
    t.engine.rename('a-L1', 'Sketch')
    expect(t.engine.canUndo()).toBe(false)
    t.engine.end()
    expect(t.engine.state()).toBe('idle')
    expect(t.engine.canUndo()).toBe(true)
  })

  it('ends an active stroke before opening another project', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    t.engine.begin(pen(2, 2), brush)
    const pending = t.engine.open(project('b', ['']))
    await expect(pending).resolves.toBe('opened')
    expect(t.engine.canUndo()).toBe(false)
  })

  it('dispose is final, idempotent and silent afterwards', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000', '']))
    t.engine.dispose()
    t.engine.dispose()
    expect(t.engine.disposed).toBe(true)
    expect(t.rasters.live).toBe(0)
    expect(() => t.engine.addLayer()).toThrow()
    expect(() => t.engine.serialize()).toThrow()
    await expect(t.engine.open(project('b', ['']))).rejects.toThrow()
    expect(t.scheduler.pending).toBe(0)
  })

  it('an open that is decoding when the engine is disposed resolves as disposed', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const pending = t.engine.open(project('b', ['#ff0000', '#00ff00']))
    const events = t.sessionEvents.length
    t.engine.dispose()
    expect(t.rasters.live).toBe(0)
    t.decoder.resolve(0)
    await expect(pending).resolves.toBe('disposed')
    await flushPromises()
    expect(t.decoder.pending).toBe(0)
    expect(t.rasters.live).toBe(0)
    // Only dispose's own state change was reported.
    expect(t.sessionEvents.length).toBe(events + 1)
  })

  it('an open whose decode rejects after dispose resolves as disposed', async () => {
    const t = setup()
    const pending = t.engine.open(project('a', ['#ff0000']))
    t.engine.dispose()
    t.decoder.reject(0)
    await expect(pending).resolves.toBe('disposed')
    expect(t.engine.state()).toBe('disposed')
  })
})

describe('DrawingEngine undo and redo', () => {
  it('restores the earlier pixels through a new raster', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    const before = pixels(t, 0)
    stroke(t)
    const after = pixels(t, 0)
    expect(after).not.toBe(before)
    const original = t.rasters.fake.created[0]
    const undo = t.engine.undo()
    expect(t.engine.state()).toBe('restoring')
    // The entry stays in history until the restore commits.
    expect(t.engine.strokes()).toHaveLength(1)
    await t.decoder.drain()
    await undo
    expect(t.engine.state()).toBe('idle')
    expect(pixels(t, 0)).toBe(before)
    expect(t.engine.canRedo()).toBe(true)
    expect(original.data.length).toBe(0)
    expect(t.rasters.live).toBe(1)
    const redo = t.engine.redo()
    await t.decoder.drain()
    await redo
    expect(pixels(t, 0)).toBe(after)
  })

  it('keeps the layer and the history entry when decoding the snapshot fails', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    const drawn = pixels(t, 0)
    const undo = t.engine.undo()
    t.decoder.reject(0)
    await expect(undo).rejects.toThrow('Could not decode')
    expect(t.engine.state()).toBe('idle')
    expect(pixels(t, 0)).toBe(drawn)
    expect(t.engine.strokes()).toHaveLength(1)
    expect(t.engine.canUndo()).toBe(true)
    expect(t.rasters.live).toBe(1)
  })

  it('keeps the layer when the temporary raster cannot be allocated', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    const drawn = pixels(t, 0)
    t.failAllocation()
    const undo = t.engine.undo()
    t.decoder.resolve(0)
    await expect(undo).rejects.toBeInstanceOf(RasterAllocationError)
    expect(pixels(t, 0)).toBe(drawn)
    expect(t.engine.strokes()).toHaveLength(1)
    expect(t.rasters.live).toBe(1)
  })

  it('restores a blank layer without decoding', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const blank = pixels(t, 0)
    stroke(t)
    await t.engine.undo()
    expect(t.decoder.pending).toBe(0)
    expect(pixels(t, 0)).toBe(blank)
  })

  it('a restore overtaken by an open changes nothing', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    const undo = t.engine.undo()
    const open = t.engine.open(project('b', ['']))
    await expect(open).resolves.toBe('opened')
    t.decoder.resolve(0)
    await undo
    expect(t.engine.meta()?.id).toBe('b')
    expect(t.engine.canRedo()).toBe(false)
    expect(t.engine.state()).toBe('idle')
    expect(t.rasters.live).toBe(1)
  })

  it('a restore overtaken by dispose changes nothing', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    const undo = t.engine.undo()
    t.engine.dispose()
    t.decoder.resolve(0)
    await expect(undo).resolves.toBeUndefined()
    expect(t.rasters.live).toBe(0)
  })

  it('ignores undo while a restore is running', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    stroke(t)
    const first = t.engine.undo()
    await t.engine.undo()
    expect(t.decoder.pending).toBe(1)
    await t.decoder.drain()
    await first
    expect(t.engine.strokes()).toHaveLength(1)
  })
})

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
    t.engine.updateMeta({ title: 'Renamed' })
    expect(t.docEvents).toEqual(['layer', 'meta'])
    expect(t.sessionEvents).toEqual(['active-layer'])
    expect(t.engine.serialize().title).toBe('Renamed')
  })

  it('serialize keeps the saved form of the project', async () => {
    const t = setup()
    const data = project('a', ['#ff0000', ''])
    await openNow(t, data)
    const saved = t.engine.serialize()
    expect(saved).toEqual({ ...data, dpi: 96 })
    t.engine.updateMeta({ cloudId: 'c1' })
    expect(t.engine.serialize()).toMatchObject({ cloudId: 'c1' })
    t.engine.updateMeta({ cloudId: null })
    expect('cloudId' in t.engine.serialize()).toBe(false)
  })
})

describe('baseline project compatibility', () => {
  const read = (name: string) =>
    readFileSync(new URL(`../../fixtures/${name}`, import.meta.url))
  // Fresh copies each time, so no test can change another's input.
  const fixture = (): DrawingDocument =>
    JSON.parse(
      strFromU8(unzipSync(read('baseline-v1.inkproj'))['project.json']),
    )
  const pixels = JSON.parse(read('baseline-v1.pixels.json').toString()) as {
    layers: { width: number; height: number; rgba: string }[]
  }

  // The fake decoder returns the pixels the baseline build decoded from
  // each layer image.
  async function openFixture() {
    const doc = fixture()
    doc.layers.forEach((layer, i) => {
      const { width, height, rgba } = pixels.layers[i]
      registerImage(
        layer.png,
        width,
        height,
        new Uint8ClampedArray(Buffer.from(rgba, 'base64')),
      )
    })
    const t = setup()
    expect(await openNow(t, doc)).toBe('opened')
    return { t, doc }
  }

  it('opens the baseline fixture with its ids, metadata and layer properties', async () => {
    const { t, doc } = await openFixture()
    expect(t.engine.meta()).toMatchObject({
      id: doc.id,
      title: doc.title,
      width: doc.width,
      height: doc.height,
      background: doc.background,
      dpi: doc.dpi,
    })
    expect(t.engine.list()).toEqual(
      // toEqual treats the undefined png as absent, as in list().
      doc.layers.map((layer) => ({
        locked: false,
        blend: 'source-over',
        ...layer,
        png: undefined,
      })),
    )
  })

  it('saves the fixture unchanged: baseline-valid, untouched layer images byte-identical', async () => {
    const { t, doc } = await openFixture()
    const saved = JSON.parse(JSON.stringify(t.engine.serialize()))
    expect(() => validateBaselineDocument(saved)).not.toThrow()
    expect(saved).toEqual(doc)
  })

  it('after a stroke, only the stroked layer image changes', async () => {
    const { t, doc } = await openFixture()
    stroke(t)
    // The stroked layer's image comes from the fake canvas encoder, which no
    // validator accepts; real encodings are checked in the browser specs.
    const saved = t.engine.serialize()
    expect(saved.layers.map((l, i) => l.png === doc.layers[i].png)).toEqual([
      true,
      true,
      false,
    ])
    expect(saved.layers.map((l) => ({ ...l, png: '' }))).toEqual(
      doc.layers.map((l) => ({ ...l, png: '' })),
    )
  })
})

describe('DrawingEngine lifecycle table', () => {
  type State =
    'empty' | 'idle' | 'opening' | 'drawing' | 'restoring' | 'disposed'
  const states: State[] = [
    'empty',
    'idle',
    'opening',
    'drawing',
    'restoring',
    'disposed',
  ]

  // Puts a fresh engine in the given state. Every state with a document has
  // project "a" open with one stroke on its painted layer, so undo has an
  // image to decode.
  async function enter(state: State) {
    const t = setup()
    if (state === 'empty') return t
    await openNow(t, project('a', ['#ff0000', '']))
    t.engine.setActive('a-L1')
    stroke(t)
    if (state === 'opening') void t.engine.open(project('b', ['#00ff00']))
    if (state === 'drawing') t.engine.begin(pen(2, 2), brush)
    if (state === 'restoring') void t.engine.undo()
    if (state === 'disposed') t.engine.dispose()
    expect(t.engine.state()).toBe(state)
    return t
  }

  // What an operation did: ran, or was refused in one of the spec's ways.
  type Outcome = 'run' | 'busy' | 'no document' | 'closed' | 'ignored'
  async function outcome(run: () => unknown): Promise<Outcome | unknown> {
    try {
      return await run()
    } catch (error) {
      const message = (error as Error).message
      if (message === BUSY_MESSAGE) return 'busy'
      if (message === NO_DOCUMENT_MESSAGE) return 'no document'
      if (message === 'The drawing engine was closed') return 'closed'
      throw error
    }
  }

  type Setup = Awaited<ReturnType<typeof enter>>
  const table: Record<string, [(t: Setup) => Promise<unknown>, Outcome[]]> = {
    // Columns: empty, idle, opening, drawing, restoring, disposed.
    'stroke begin': [
      async (t) => (t.engine.begin(pen(3, 3), brush) ? 'run' : 'ignored'),
      ['ignored', 'run', 'ignored', 'ignored', 'ignored', 'closed'],
    ],
    'structural edit': [
      async (t) => (t.engine.addLayer(), 'run'),
      ['no document', 'run', 'busy', 'busy', 'busy', 'closed'],
    ],
    'property edit': [
      async (t) => (t.engine.setOpacity('a-L1', 0.5), 'run'),
      ['no document', 'run', 'busy', 'run', 'run', 'closed'],
    ],
    updateMeta: [
      async (t) => (t.engine.updateMeta({ title: 'Renamed' }), 'run'),
      ['no document', 'run', 'busy', 'run', 'run', 'closed'],
    ],
    setActive: [
      async (t) => (t.engine.setActive('a-L2') ? 'run' : 'ignored'),
      ['ignored', 'run', 'busy', 'run', 'run', 'closed'],
    ],
    undo: [
      async (t) => {
        // A restore that starts asks for one more decode.
        const pending = t.decoder.pending
        const undo = t.engine.undo()
        const started = t.decoder.pending > pending
        await t.decoder.drain()
        await undo
        return started ? 'run' : 'ignored'
      },
      ['ignored', 'run', 'ignored', 'ignored', 'ignored', 'closed'],
    ],
    serialize: [
      async (t) => (t.engine.serialize().id === 'a' ? 'run' : 'wrong document'),
      ['no document', 'run', 'run', 'busy', 'busy', 'closed'],
    ],
    exportPNG: [
      async (t) =>
        (await t.engine.exportPNG()).size > 0 ? 'run' : 'empty file',
      ['no document', 'run', 'run', 'run', 'run', 'closed'],
    ],
    preview: [
      async (t) => (t.engine.preview() === undefined ? 'ignored' : 'run'),
      ['ignored', 'run', 'run', 'run', 'run', 'closed'],
    ],
    pick: [
      async (t) => (t.engine.pick(pen(1, 1)) === undefined ? 'ignored' : 'run'),
      ['ignored', 'run', 'run', 'run', 'run', 'closed'],
    ],
    dispose: [
      async (t) => {
        const was = t.engine.disposed
        t.engine.dispose()
        return was ? 'ignored' : 'run'
      },
      ['run', 'run', 'run', 'run', 'run', 'ignored'],
    ],
  }

  for (const [name, [run, expected]] of Object.entries(table))
    for (const [i, state] of states.entries())
      it(`${name} while ${state}: ${expected[i]}`, async () => {
        const t = await enter(state)
        expect(await outcome(() => run(t))).toBe(expected[i])
      })

  it('open from each state', async () => {
    for (const state of states) {
      const t = await enter(state)
      const result = t.engine.open(project('c', ['']))
      if (state === 'disposed') {
        await expect(result).rejects.toThrow('closed')
        continue
      }
      await t.decoder.drain()
      await expect(result).resolves.toBe('opened')
      expect(t.engine.meta()?.id).toBe('c')
      expect(t.engine.state()).toBe('idle')
    }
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
    const onCommitted = () => void seen.push(t.engine.meta()?.id)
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
    expect(t.engine.meta()?.id).toBe('a')
    expect(t.engine.canUndo()).toBe(true)
    expect(t.rasters.live).toBe(live)
  })

  it.each(['#ffffff', '#123456', 'transparent'])(
    'start with a transparent layer on a %s background',
    async (background) => {
      const t = setup()
      await t.engine.open(blankDocument({ width: W, height: H, background }))
      expect(t.engine.meta()?.background).toBe(background)
      const [layer] = t.rasters.fake.created
      expect(layer.data.every((v) => v === 0)).toBe(true)
    },
  )
})
