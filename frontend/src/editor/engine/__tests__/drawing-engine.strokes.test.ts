import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  STROKE_NOT_UNDONE_MESSAGE,
  STROKE_UNDONE_MESSAGE,
} from '../drawing-engine'
import {
  H,
  W,
  brush,
  openNow,
  pen,
  project,
  setup,
  type EngineSetup,
  stateOf,
} from '../../test-support/engine-test-kit'
import { clipRect, footprintBounds, type Rect } from '../../geometry'
import { Renderer } from '../../rendering/renderer'
import { flushPromises } from '../../test-support/scheduling'
import { wasmBrush, type PaintPatch } from '../../brush/wasm-brush'

// The engine picks the Rust brush only for this hardness and spacing.
const wasmSettings = { ...brush, spacing: 18 }

const fillKernel: PaintPatch = (pixels) => {
  for (let i = 0; i < pixels.length; i += 4) pixels.set([0, 0, 255, 255], i)
}

function footprint(
  from: { x: number; y: number },
  to: { x: number; y: number },
  size = brush.size,
) {
  return clipRect(footprintBounds(from, to, size), W, H)
}

function spyInvalidate() {
  const rects: (Rect | undefined)[] = []
  const spy = vi
    .spyOn(Renderer.prototype, 'invalidate')
    .mockImplementation(function (this: Renderer, rect?: Rect) {
      rects.push(rect)
    })
  return { rects, spy }
}

// Pixels of a layer raster outside a rectangle.
function outside(t: EngineSetup, layer: number, rect: Rect) {
  const c = t.rasters.fake.created[layer]
  const out: number[] = []
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (
        x >= rect.x &&
        x < rect.x + rect.width &&
        y >= rect.y &&
        y < rect.y + rect.height
      )
        continue
      out.push(c.data[(y * W + x) * 4 + 3])
    }
  return out
}

const alphaAt = (t: EngineSetup, layer: number, x: number, y: number) =>
  t.rasters.fake.created[layer].data[(y * W + x) * 4 + 3]

afterEach(() => vi.restoreAllMocks())

describe('stroke regions', () => {
  it('each segment paints and invalidates its clipped footprint', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const { rects } = spyInvalidate()
    t.engine.begin(pen(2, 2), brush)
    t.engine.move(pen(5, 3))
    const first = footprint({ x: 2, y: 2 }, { x: 2, y: 2 })!
    const second = footprint({ x: 2, y: 2 }, { x: 5, y: 3 })!
    expect(rects).toEqual([first, second])
    expect(alphaAt(t, 0, 2, 2)).toBe(255)
    expect(alphaAt(t, 0, 5, 3)).toBe(255)
    t.engine.end()
  })

  it('segments with footprints wholly outside paint and invalidate nothing', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const { rects } = spyInvalidate()
    expect(t.engine.begin(pen(-50, -50), brush)).toBe(true)
    t.engine.move(pen(-40, -45))
    t.engine.move(pen(W + 30, -20))
    expect(rects).toEqual([])
    expect(t.rasters.fake.created[0].data.every((v) => v === 0)).toBe(true)
    t.engine.end()
  })

  it('footprint overlapping the edge from outside paints inside', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const { rects } = spyInvalidate()
    t.engine.begin(pen(-1, 3), brush)
    const region = footprint({ x: -1, y: 3 }, { x: -1, y: 3 })!
    expect(region.x).toBe(0)
    expect(rects).toEqual([region])
    expect(alphaAt(t, 0, 0, 3)).toBe(255)
    expect(outside(t, 0, region).every((a) => a === 0)).toBe(true)
    t.engine.end()
  })

  it('takes positions from the given mapping only', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    Object.assign(t.display, {
      getBoundingClientRect() {
        throw new Error('The engine must not read the layout')
      },
    })
    t.view.toDocument = ({ clientX, clientY }) => ({
      x: clientX - 100,
      y: clientY / 10,
    })
    const { rects } = spyInvalidate()
    expect(t.engine.begin(pen(102, 20), brush)).toBe(true)
    t.engine.move(pen(105, 30))
    t.engine.end()
    expect(rects).toEqual([
      footprint({ x: 2, y: 2 }, { x: 2, y: 2 }),
      footprint({ x: 2, y: 2 }, { x: 5, y: 3 }),
    ])
    vi.restoreAllMocks()
    t.scheduler.run()
    t.engine.show(t.engine.activeDocument!)
    expect(t.engine.pick(pen(107, 50))).toBe('#ff0000')
  })

  it('samples without a position in the document are ignored', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const { toDocument } = t.view
    t.view.toDocument = () => null
    expect(t.engine.begin(pen(2, 2), brush)).toBe(false)
    t.view.toDocument = toDocument
    t.engine.begin(pen(2, 2), brush)
    const { rects } = spyInvalidate()
    t.view.toDocument = () => null
    t.engine.move(pen(5, 3))
    expect(rects).toEqual([])
    t.view.toDocument = toDocument
    t.engine.end()
    expect(t.engine.canUndo()).toBe(true)
  })

  it('a stroke wholly outside records no history and no document change', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    t.docEvents.length = 0
    t.sessionEvents.length = 0
    t.engine.begin(pen(-50, -50), brush)
    t.engine.move(pen(-40, -40))
    t.engine.end()
    expect(t.engine.canUndo()).toBe(false)
    expect(t.docEvents).toEqual([])
    expect(t.sessionEvents).not.toContain('history')
    expect(stateOf(t.engine)).toBe('idle')
  })

  it('a stroke with pixels records one history entry and one document change', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const changes: unknown[] = []
    t.engine.onDocumentChange = (c) => changes.push(c)
    t.engine.begin(pen(2, 2), brush)
    t.engine.move(pen(5, 3))
    t.engine.move(pen(6, 4))
    t.engine.end()
    expect(t.engine.steps()).toHaveLength(1)
    expect(changes).toEqual([
      {
        kind: 'pixels',
        layerId: 'a-L1',
        rect: footprint({ x: 2, y: 2 }, { x: 6, y: 4 }),
      },
    ])
  })

  it('property edits during a stroke keep the stroke on its layer', async () => {
    const t = setup()
    await openNow(t, project('a', ['', '']))
    expect(t.engine.activeLayerId()).toBe('a-L2')
    t.engine.begin(pen(1, 1), brush)
    t.engine.setActive('a-L1')
    t.engine.setVisibility('a-L2', false)
    t.engine.edit({ locked: true })
    t.engine.move(pen(6, 4))
    t.engine.end()
    expect(alphaAt(t, 1, 6, 4)).toBe(255)
    expect(t.rasters.fake.created[0].data.every((v) => v === 0)).toBe(true)
    expect(t.engine.steps()).toEqual([{ kind: 'stroke', layer: 'Layer 2' }])
  })

  it('stamping leaves context state unchanged', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const ctx = t.rasters.fake.created[0].ctx
    const before = ctx.stateSnapshot()
    t.engine.begin(pen(2, 2), { ...brush, eraser: true })
    t.engine.move(pen(5, 3))
    t.engine.end()
    expect(ctx.stateSnapshot()).toEqual(before)
  })
})

describe('Rust brush contract', () => {
  it('paints through the patch adapter when the Rust brush is selected', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    t.engine.setRasterBrush(wasmBrush(fillKernel))
    expect(t.engine.brushMode()).toBe('wasm')
    t.engine.begin(pen(2, 2), wasmSettings)
    t.engine.end()
    const calls = t.rasters.fake.created[0].ctx.calls
    expect(calls.filter((c) => c.startsWith('putImageData'))).toHaveLength(1)
    expect(calls.some((c) => c.startsWith('fill '))).toBe(false)
  })

  it('compute failure paints the segment once with Canvas 2D', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup()
    await openNow(t, project('a', ['']))
    const kernel = vi.fn<PaintPatch>(() => {
      throw new Error('trap')
    })
    t.engine.setRasterBrush(wasmBrush(kernel))
    t.sessionEvents.length = 0
    t.engine.begin(pen(2, 2), wasmSettings)
    const calls = t.rasters.fake.created[0].ctx.calls
    expect(calls.filter((c) => c.startsWith('fill '))).toHaveLength(1)
    expect(calls.some((c) => c.startsWith('putImageData'))).toBe(false)
    expect(alphaAt(t, 0, 2, 2)).toBe(255)
    expect(warn).toHaveBeenCalledTimes(1)
    t.engine.end()
    expect(t.engine.canUndo()).toBe(true)
    // fallback emits a brush-mode session change
    expect(t.sessionEvents).toContain('brush-mode')
    expect(t.engine.brushMode()).toBe('canvas')
  })

  it('drawing continues on Canvas 2D after a fallback', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup()
    await openNow(t, project('a', ['']))
    const kernel = vi.fn<PaintPatch>(() => {
      throw new Error('trap')
    })
    t.engine.setRasterBrush(wasmBrush(kernel))
    t.engine.begin(pen(1, 1), wasmSettings)
    t.engine.move(pen(4, 2))
    t.engine.end()
    t.engine.begin(pen(6, 4), wasmSettings)
    t.engine.end()
    expect(kernel).toHaveBeenCalledTimes(1)
    expect(alphaAt(t, 0, 6, 4)).toBe(255)
    expect(t.engine.steps()).toHaveLength(2)
  })

  it('commit failure aborts the stroke, restores the layer through a temporary raster and records no history', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    const original = Array.from(t.rasters.fake.created[0].data)
    t.engine.setRasterBrush(wasmBrush(fillKernel))
    t.engine.begin(pen(2, 2), wasmSettings)
    t.sessionEvents.length = 0
    t.docEvents.length = 0
    t.rasters.fake.created[0].ctx.failWrites = true
    t.engine.move(pen(5, 3))
    expect(stateOf(t.engine)).toBe('restoring')
    expect(t.sessionEvents).toContain('brush-mode')
    // The pointer is released while the layer is being restored.
    t.engine.end()
    expect(t.engine.begin(pen(1, 1), brush)).toBe(false)
    await t.decoder.drain()
    await flushPromises()
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.notices).toEqual([STROKE_UNDONE_MESSAGE])
    const restored = t.rasters.fake.created[t.rasters.fake.created.length - 1]
    expect(Array.from(restored.data)).toEqual(original)
    expect(t.rasters.live).toBe(1)
    expect(t.engine.canUndo()).toBe(false)
    expect(t.engine.activeDocument!.integrity).toBe('ok')
    expect(t.docEvents).toEqual([])
    expect(t.engine.brushMode()).toBe('canvas')
  })

  it('commit failure with a failed restore marks integrity suspect and never says the stroke was undone', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    t.engine.setRasterBrush(wasmBrush(fillKernel))
    t.engine.begin(pen(2, 2), wasmSettings)
    t.rasters.fake.created[0].ctx.failWrites = true
    t.sessionEvents.length = 0
    t.engine.move(pen(5, 3))
    t.decoder.reject(0)
    await flushPromises()
    expect(t.engine.activeDocument!.integrity).toBe('suspect')
    expect(t.sessionEvents).toContain('integrity')
    expect(t.notices).toEqual([STROKE_NOT_UNDONE_MESSAGE])
    expect(t.notices).not.toContain(STROKE_UNDONE_MESSAGE)
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.engine.canUndo()).toBe(false)
    // What is on screen can still be downloaded.
    expect(t.engine.activeDocument!.serialize().id).toBe('a')
    // The suspension ends when another document opens.
    await openNow(t, project('b', ['']))
    expect(t.engine.activeDocument!.integrity).toBe('ok')
  })

  it('a brush abort overtaken by an open reports nothing', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    t.engine.setRasterBrush(wasmBrush(fillKernel))
    t.engine.begin(pen(2, 2), wasmSettings)
    t.rasters.fake.created[0].ctx.failWrites = true
    t.engine.move(pen(5, 3))
    const open = t.engine.open(project('b', ['']))
    await expect(open).resolves.toBe('opened')
    t.decoder.reject(0)
    await flushPromises()
    expect(t.notices).toEqual([])
    expect(t.engine.activeDocument!.integrity).toBe('ok')
    expect(t.engine.activeDocument?.meta()?.id).toBe('b')
  })
})

describe('previews during a stroke', () => {
  it('are not encoded again until the stroke ends', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const id = t.engine.list()[0].id
    const layer = t.engine.preview(id, 4)
    const whole = t.engine.preview(undefined, 4)
    const made = t.rasters.fake.created.length
    t.engine.begin(pen(2, 2), brush)
    t.engine.move(pen(5, 3))
    // The panel re-renders while drawing; it keeps the last images.
    expect(t.engine.preview(id, 4)).toBe(layer)
    expect(t.engine.preview(undefined, 4)).toBe(whole)
    expect(t.rasters.fake.created.length).toBe(made)
    t.engine.end()
    expect(t.engine.preview(id, 4)).not.toBe(layer)
    expect(t.engine.preview(undefined, 4)).not.toBe(whole)
  })
})
