import { describe, expect, it, vi } from 'vitest'
import {
  H,
  W,
  brush,
  openNow,
  pen,
  project,
  setup,
  stroke,
  type EngineSetup,
  stateOf,
} from '../../test-support/engine-test-kit'
import { flushPromises } from '../../test-support/scheduling'
import { seeded } from '../../test-support/seeded-random'
import { wasmBrush } from '../../brush/wasm-brush'
import type { DrawingDocument } from '../../document/drawing-document'
import { knownEncoding } from '../../raster/layer-image'
import type { RasterSurface } from '../../raster/raster-factory'
import type { EngineDocument } from '../engine-document'

const LAYER = W * H * 4

async function add(t: EngineSetup, data: DrawingDocument) {
  await expect(openNow(t, data)).resolves.toBe('opened')
  return t.engine.activeDocument!
}

// Every byte of every layer.
const bytes = (document: EngineDocument) =>
  document.content.layers.map((layer) =>
    Array.from(layer.raster.ctx.getImageData(0, 0, W, H).data),
  )
const screen = (t: EngineSetup) => Array.from(t.display.data)

async function drain(t: EngineSetup, work: Promise<unknown>) {
  await t.decoder.drain()
  await work
}

// Damages the shown document with a brush failure that cannot be undone.
async function damage(t: EngineSetup) {
  t.engine.setRasterBrush(wasmBrush((pixels) => void pixels.fill(255)))
  t.engine.begin(pen(2, 2), { ...brush, spacing: 18 })
  for (const canvas of t.rasters.fake.created) canvas.ctx.failWrites = true
  t.engine.move(pen(5, 3))
  t.decoder.reject(0)
  await flushPromises()
  for (const canvas of t.rasters.fake.created) canvas.ctx.failWrites = false
}

describe('several documents', () => {
  it('stay open next to each other, with one of them shown', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000', '']))
    const b = await add(t, project('b', ['#00ff00']))
    const c = await add(t, project('c', ['', '', '']))
    expect(t.rasters.live).toBe(6)
    expect(t.engine.documents()).toEqual([a, b, c])
    expect(t.engine.activeDocument).toBe(c)
    t.engine.show(a)
    expect(t.engine.activeDocument?.meta()?.id).toBe('a')
    expect(t.engine.list()).toHaveLength(2)
    expect(new Set([a.session, b.session, c.session]).size).toBe(3)
  })

  it('keep their own layers, active layer and undo steps', async () => {
    const t = setup()
    const a = await add(t, project('a', ['', '']))
    t.engine.setActive('a-L1')
    stroke(t)
    stroke(t)
    await drain(t, t.engine.undo())
    const b = await add(t, project('b', ['']))
    expect(t.engine.canUndo()).toBe(false)
    expect(t.engine.canRedo()).toBe(false)
    stroke(t)
    t.engine.addLayer()
    t.engine.removeLayer(t.engine.activeLayerId())
    t.engine.show(a)
    expect(t.engine.activeLayerId()).toBe('a-L1')
    expect(t.engine.list()).toHaveLength(2)
    expect(t.engine.canUndo()).toBe(true)
    expect(t.engine.canRedo()).toBe(true)
    t.engine.show(b)
    expect(t.engine.canUndo()).toBe(false)
  })

  it('look exactly the same after many switches', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000', '']))
    t.engine.begin(pen(2, 2), { ...brush, opacity: 37 })
    t.engine.move(pen(6, 4))
    t.engine.end()
    t.scheduler.run()
    const layers = bytes(a)
    const shown = screen(t)
    const b = await add(t, project('b', ['#00ff00']))
    for (let i = 0; i < 20; i++) t.engine.show(i % 2 ? b : a)
    t.engine.show(a)
    expect(bytes(a)).toEqual(layers)
    expect(screen(t)).toEqual(shown)
  })

  it('are shown without decoding, encoding, allocating or a new preview', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000', '#0000ff']))
    stroke(t)
    const preview = t.engine.preview()
    const b = await add(t, project('b', ['#00ff00']))
    t.engine.preview()
    const made = t.rasters.fake.count()
    const encoded = t.engine.stats().encodes
    const { frames } = t.engine.stats()
    const png = vi.spyOn(t.rasters.fake.created[0], 'toDataURL')
    t.engine.show(a)
    expect(t.engine.preview()).toBe(preview)
    t.engine.show(b)
    expect(t.rasters.fake.count()).toBe(made)
    expect(t.engine.stats().encodes).toBe(encoded)
    expect(t.engine.stats().frames).toBe(frames + 2)
    expect(t.decoder.pending).toBe(0)
    expect(png).not.toHaveBeenCalled()
    expect(t.scheduler.pending).toBe(0)
  })

  it('with equal layer ids keep separate previews', async () => {
    const t = setup()
    const original = project('a', ['#ff0000'])
    const a = await add(t, original)
    const b = await add(t, { ...original, id: 'copy' })
    const same = b.preview('a-L1', W)
    expect(a.preview('a-L1', W)).toBe(same)
    stroke(t)
    expect(b.preview('a-L1', W)).not.toBe(same)
    expect(a.preview('a-L1', W)).toBe(same)
    t.engine.show(a)
    expect(t.engine.preview('a-L1', W)).toBe(same)
  })

  it('serialize themselves while another one is shown or drawn on', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    await add(t, project('b', ['']))
    t.engine.begin(pen(2, 2), brush)
    expect(a.busy).toBe(false)
    expect(a.serialize().id).toBe('a')
    expect(t.engine.activeDocument!.busy).toBe(true)
    expect(() => t.engine.activeDocument!.serialize()).toThrow()
    t.engine.end()
  })

  it('report changes together with the document they belong to', async () => {
    const t = setup()
    const seen: [string, string | undefined][] = []
    t.engine.onDocumentChange = (change, document) =>
      seen.push([change.kind, document.meta().id])
    const a = await add(t, project('a', ['']))
    await add(t, project('b', ['']))
    a.updateMeta({ title: 'Renamed' })
    stroke(t)
    expect(seen).toEqual([
      ['meta', 'a'],
      ['pixels', 'b'],
    ])
  })
})

describe('showing another document', () => {
  it('ends a stroke in its own document', async () => {
    const t = setup()
    const a = await add(t, project('a', ['']))
    const b = await add(t, project('b', ['']))
    const before = bytes(a)
    t.engine.begin(pen(2, 2), brush)
    t.engine.show(a)
    t.engine.move(pen(6, 4))
    t.engine.end()
    expect(bytes(a)).toEqual(before)
    expect(b.history.entries).toHaveLength(1)
    expect(a.history.entries).toHaveLength(0)
  })

  it('is refused during an undo step, which then completes', async () => {
    const t = setup()
    const a = await add(t, project('a', ['']))
    const b = await add(t, project('b', ['#ff0000']))
    const before = bytes(b)
    stroke(t)
    const undo = t.engine.undo()
    expect(() => t.engine.show(a)).toThrow()
    await drain(t, undo)
    expect(bytes(b)).toEqual(before)
    t.engine.show(a)
    expect(t.engine.activeDocument).toBe(a)
  })

  it('drops the pending frame of the previous one', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    await add(t, project('b', ['#00ff00']))
    t.engine.setOpacity('b-L1', 0.5)
    expect(t.scheduler.pending).toBe(1)
    t.engine.show(a)
    const shown = screen(t)
    expect(t.scheduler.pending).toBe(0)
    t.scheduler.run()
    expect(screen(t)).toEqual(shown)
  })

  it('brings the previous one back when it fails', async () => {
    const t = setup()
    const small = { width: 5, height: 4 }
    const a = await add(t, project('a', ['#ff0000'], small))
    const b = await add(t, project('b', ['#00ff00']))
    const shown = screen(t)
    const clear = t.display.ctx.clearRect.bind(t.display.ctx)
    vi.spyOn(t.display.ctx, 'clearRect')
      .mockImplementationOnce(() => {
        throw new Error('no screen')
      })
      .mockImplementation(clear)
    expect(() => t.engine.show(a)).toThrow('no screen')
    expect(t.engine.activeDocument).toBe(b)
    expect(screen(t)).toEqual(shown)
    expect(t.display.width).toBe(W)
    stroke(t)
    expect(b.serialize().id).toBe('b')
    expect(t.engine.canUndo()).toBe(true)
  })

  it('marks only the document whose brush failed', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    const b = await add(t, project('b', ['#ff0000']))
    await damage(t)
    expect(b.integrity).toBe('suspect')
    expect(a.integrity).toBe('ok')
    t.engine.show(a)
    expect(t.engine.activeDocument!.integrity).toBe('ok')
  })

  it('marks a document whose failed stroke could not be undone in time', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    t.engine.setRasterBrush(wasmBrush((pixels) => void pixels.fill(255)))
    t.engine.begin(pen(2, 2), { ...brush, spacing: 18 })
    t.rasters.fake.created[0].ctx.failWrites = true
    t.engine.move(pen(5, 3))
    t.rasters.fake.created[0].ctx.failWrites = false
    const opening = t.engine.open(project('b', ['']))
    await drain(t, opening)
    expect(a.integrity).toBe('suspect')
    expect(t.engine.activeDocument!.integrity).toBe('ok')
  })
})

describe('closing a document', () => {
  it('forgets the pictures of its layers', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    const { raster } = a.content.layers[0]
    // A released raster no longer gives access to its canvas.
    const { canvas } = raster
    const known = () => knownEncoding({ canvas } as RasterSurface)
    a.serialize()
    expect(known()).toBeTruthy()
    t.engine.close(a)
    expect(known()).toBeUndefined()
  })

  // A write without an answer from storage can keep the document reachable for long.
  it.each(['close', 'dispose'] as const)(
    'gives up everything it held, also if it stays referenced (%s)',
    async (how) => {
      const t = setup()
      const a = await add(t, project('a', ['#ff0000']))
      stroke(t)
      stroke(t)
      await drain(t, t.engine.undo())
      a.preview()
      const { canvas } = a.content.layers[0].raster
      expect([a.history.canUndo, a.history.canRedo]).toEqual([true, true])
      expect(a.history.images()).toHaveLength(4)
      expect(a.previews.size).toBe(1)

      if (how === 'close') t.engine.close(a)
      else t.engine.dispose()
      expect([a.history.canUndo, a.history.canRedo]).toEqual([false, false])
      expect(a.history.images()).toEqual([])
      expect(a.encodedLayers()).toEqual([])
      expect(a.previews.size).toBe(0)
      expect(t.rasters.live).toBe(0)
      expect([canvas.width, canvas.height]).toEqual([0, 0])
    },
  )

  it('keeps no undo step that was still being restored', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    stroke(t)
    const undo = t.engine.undo()
    t.engine.close(a)
    await drain(t, undo)
    expect(a.history.images()).toEqual([])
    expect(t.rasters.live).toBe(0)
  })

  it('that is not shown releases only its own rasters', async () => {
    const t = setup()
    const a = await add(t, project('a', ['', '']))
    const b = await add(t, project('b', ['']))
    const shown = screen(t)
    t.engine.close(a)
    expect(a.closed).toBe(true)
    expect(t.rasters.live).toBe(1)
    expect(t.engine.activeDocument).toBe(b)
    expect(screen(t)).toEqual(shown)
    expect(() => a.serialize()).toThrow()
    expect(() => t.engine.show(a)).toThrow()
  })

  it('shows the next one first', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    const b = await add(t, project('b', ['']))
    t.engine.close(b, a)
    expect(t.engine.activeDocument).toBe(a)
    expect(t.rasters.live).toBe(1)
    expect(stateOf(t.engine)).toBe('idle')
  })

  it('releases nothing when the next one cannot be shown', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    const b = await add(t, project('b', ['']))
    stroke(t)
    t.display.ctx.failWrites = true
    expect(() => t.engine.close(b, a)).toThrow()
    t.display.ctx.failWrites = false
    expect(b.closed).toBe(false)
    expect(t.engine.activeDocument).toBe(b)
    expect(t.rasters.live).toBe(2)
    expect(t.engine.canUndo()).toBe(true)
  })

  it('leaves no pixels behind after the last one', async () => {
    const t = setup()
    const a = await add(t, project('a', ['']))
    expect(t.rasters.displayBytes).toBe(LAYER)
    t.engine.close(a)
    expect(t.rasters.live).toBe(0)
    expect(t.rasters.displayBytes).toBe(0)
    expect([t.display.width, t.display.height]).toEqual([0, 0])
    expect(stateOf(t.engine)).toBe('empty')
    expect(t.engine.activeDocument).toBeNull()
    await add(t, project('b', ['']))
    expect(stateOf(t.engine)).toBe('idle')
  })

  it('drops an undo step that ends afterwards', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    const b = await add(t, project('b', ['#00ff00']))
    stroke(t)
    const undo = t.engine.undo()
    t.engine.close(b, a)
    const before = bytes(a)
    const events = t.docEvents.length
    await drain(t, undo)
    expect(bytes(a)).toEqual(before)
    expect(t.docEvents).toHaveLength(events)
    expect(t.rasters.live).toBe(1)
    expect(stateOf(t.engine)).toBe('idle')
  })

  it('drops the recovery of a failed stroke that ends afterwards', async () => {
    const t = setup()
    const a = await add(t, project('a', ['#ff0000']))
    const b = await add(t, project('b', ['#00ff00']))
    t.engine.setRasterBrush(wasmBrush((pixels) => void pixels.fill(255)))
    t.engine.begin(pen(2, 2), { ...brush, spacing: 18 })
    for (const canvas of t.rasters.fake.created) canvas.ctx.failWrites = true
    t.engine.move(pen(5, 3))
    for (const canvas of t.rasters.fake.created) canvas.ctx.failWrites = false
    t.engine.close(b, a)
    t.decoder.reject(0)
    await flushPromises()
    expect(a.integrity).toBe('ok')
    expect(t.notices).toEqual([])
  })

  it('that is not shown leaves a pending opening alone', async () => {
    const t = setup()
    const a = await add(t, project('a', ['']))
    await add(t, project('b', ['']))
    const opening = t.engine.open(project('c', ['#ff0000']))
    t.engine.close(a)
    await t.decoder.drain()
    await expect(opening).resolves.toBe('opened')
    expect(t.engine.documents()).toHaveLength(2)
  })
})

describe('any order of actions', () => {
  it.each([1, 2, 3, 4, 5])('keeps documents apart (seed %i)', async (seed) => {
    const t = setup()
    const random = seeded(seed)
    const pick = <T>(items: readonly T[]) =>
      items[Math.floor(random() * items.length)]
    // What each document must look like.
    const expected = new Map<EngineDocument, number[][]>()
    let opened = 0
    const actions: Record<string, () => Promise<unknown> | void> = {
      async open() {
        const id = `p${++opened}`
        const document = await add(t, project(id, ['#ff0000', '']))
        expected.set(document, bytes(document))
      },
      async 'failed open'() {
        const opening = t.engine.open(project('x', ['#ff0000']))
        const failed = expect(opening).rejects.toThrow()
        t.decoder.reject(0)
        await failed
      },
      show: () => t.engine.show(pick(t.engine.documents())),
      draw() {
        stroke(t)
        const shown = t.engine.activeDocument!
        expected.set(shown, bytes(shown))
      },
      async undo() {
        await drain(t, t.engine.undo())
        const shown = t.engine.activeDocument!
        expected.set(shown, bytes(shown))
      },
      copy: () => pick(t.engine.documents()).becomeCopy(`c${++opened}`, 'C'),
      close() {
        const document = pick(t.engine.documents())
        const others = t.engine.documents().filter((d) => d !== document)
        t.engine.close(document, pick(others))
        expected.delete(document)
      },
    }
    for (let step = 0; step < 60; step++) {
      const empty = !t.engine.documents().length
      await actions[empty ? 'open' : pick(Object.keys(actions))]()
      const documents = t.engine.documents()
      expect(documents).toHaveLength(expected.size)
      for (const [document, pixels] of expected)
        expect(bytes(document)).toEqual(pixels)
      const shown = t.engine.activeDocument
      if (shown) expect(documents).toContain(shown)
      else expect(documents).toHaveLength(0)
      const layers = documents.reduce(
        (sum, document) => sum + document.content.layers.length,
        0,
      )
      expect(t.rasters.liveBytes).toBe(layers * LAYER)
      expect(t.rasters.displayBytes).toBe(shown ? LAYER : 0)
    }
  })
})
