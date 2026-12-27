import { describe, it, expect, afterEach } from 'vitest'
import { DocumentState, type DocumentMeta } from '../../document/document-state'
import { compositeRegion } from '../compositor'
import { Renderer } from '../renderer'
import type { BlendMode, LayerProps } from '../../document/drawing-document'
import {
  asCanvas,
  asContext,
  pixelCanvas,
  type PixelCanvas,
} from '../../test-support/pixel-canvas'
import { fakeRasterFactory } from '../../test-support/fake-rasters'
import { manualScheduler } from '../../test-support/scheduling'
import { seeded } from '../../test-support/seeded-random'

const meta = (over: Partial<DocumentMeta> = {}): DocumentMeta => ({
  id: 'doc',
  title: 'T',
  width: 12,
  height: 9,
  dpi: 96,
  background: '#ffffff',
  ...over,
})
const props = (over: Partial<LayerProps> = {}): LayerProps => ({
  name: 'L',
  visible: true,
  opacity: 1,
  locked: false,
  blend: 'source-over',
  ...over,
})

function setup(
  count = 2,
  m: Partial<DocumentMeta> = {},
  opts: { fullFrames?: boolean; instrument?: boolean } = {},
) {
  const factory = fakeRasterFactory()
  const md = meta(m)
  const doc = DocumentState.fromLayers(
    md,
    Array.from({ length: count }, (_, i) => ({
      id: `l${i}`,
      props: props(),
      raster: factory.create(md.width, md.height),
    })),
  )
  const display = pixelCanvas(1, 1)
  const scheduler = manualScheduler()
  const renderer = new Renderer(asCanvas(display), asContext(display.ctx), {
    factory,
    scheduler,
    ...opts,
  })
  return { factory, doc, display, scheduler, renderer }
}
const fake = (doc: DocumentState, i: number) =>
  doc.layers[i].raster.canvas as unknown as PixelCanvas
const fill = (
  c: PixelCanvas,
  style: string,
  x: number,
  y: number,
  w: number,
  h: number,
  op = 'source-over',
) => {
  c.ctx.save()
  c.ctx.globalCompositeOperation = op
  c.ctx.fillStyle = style
  c.ctx.fillRect(x, y, w, h)
  c.ctx.restore()
}
function fullComposite(doc: DocumentState) {
  const out = pixelCanvas(doc.meta.width, doc.meta.height)
  compositeRegion(asContext(out.ctx), doc.layers, doc.meta.background, {
    x: 0,
    y: 0,
    width: doc.meta.width,
    height: doc.meta.height,
  })
  return out
}

afterEach(() => {
  performance.clearMeasures()
  performance.clearMarks()
})

describe('compositeRegion', () => {
  it('composites visible layers bottom to top with opacity and blend', () => {
    const { doc } = setup(2, { background: 'transparent' })
    fill(fake(doc, 0), '#0000ff', 0, 0, 12, 9)
    fill(fake(doc, 1), '#ff0000', 0, 0, 12, 9)
    doc.updateLayer('l1', { opacity: 0.5 })
    const out = fullComposite(doc)
    expect(Array.from(out.data.subarray(0, 4))).toEqual([128, 0, 128, 255])
    doc.updateLayer('l1', { blend: 'multiply', opacity: 1 })
    expect(Array.from(fullComposite(doc).data.subarray(0, 4))).toEqual([
      0, 0, 0, 255,
    ])
  })

  it('skips hidden and zero-opacity layers', () => {
    const { doc } = setup(3)
    doc.updateLayer('l1', { visible: false })
    doc.updateLayer('l2', { opacity: 0 })
    const ctx = pixelCanvas(12, 9).ctx
    compositeRegion(asContext(ctx), doc.layers, '#ffffff', {
      x: 0,
      y: 0,
      width: 12,
      height: 9,
    })
    expect(ctx.calls.filter((c) => c.startsWith('drawImage'))).toHaveLength(1)
  })

  it('fills opaque backgrounds and only clears for transparent', () => {
    const { doc } = setup(1)
    const a = pixelCanvas(12, 9)
    compositeRegion(asContext(a.ctx), doc.layers, '#102030', {
      x: 0,
      y: 0,
      width: 12,
      height: 9,
    })
    expect(Array.from(a.data.subarray(0, 4))).toEqual([16, 32, 48, 255])
    const b = pixelCanvas(12, 9)
    compositeRegion(asContext(b.ctx), doc.layers, 'transparent', {
      x: 0,
      y: 0,
      width: 12,
      height: 9,
    })
    expect(b.ctx.calls.some((c) => c.startsWith('fillRect'))).toBe(false)
    expect(Array.from(b.data.subarray(0, 4))).toEqual([0, 0, 0, 0])
  })

  it('uses identical integer source and destination rectangles', () => {
    const { doc } = setup(1)
    const c = pixelCanvas(12, 9)
    compositeRegion(asContext(c.ctx), doc.layers, '#ffffff', {
      x: 2,
      y: 3,
      width: 4,
      height: 5,
    })
    expect(c.ctx.calls).toContain('drawImage 2,3,4,5 2,3,4,5')
  })

  it('leaves the context state as it found it', () => {
    const { doc } = setup(2)
    doc.updateLayer('l1', { blend: 'screen', opacity: 0.4 })
    const c = pixelCanvas(12, 9)
    c.ctx.globalAlpha = 0.3
    c.ctx.globalCompositeOperation = 'multiply'
    c.ctx.fillStyle = '#123456'
    c.ctx.imageSmoothingEnabled = false
    const before = c.ctx.stateSnapshot()
    compositeRegion(asContext(c.ctx), doc.layers, '#ffffff', {
      x: 0,
      y: 0,
      width: 12,
      height: 9,
    })
    expect(c.ctx.stateSnapshot()).toEqual(before)
  })
})

describe('partial frames', () => {
  const blends: BlendMode[] = ['source-over', 'multiply', 'screen', 'overlay']
  it('equal a full composite for random edits, blends, opacity and erasing', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rand = seeded(seed)
      const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
      const { doc, display, scheduler, renderer } = setup(
        1 + Math.floor(rand() * 4),
        {
          background: rand() < 0.5 ? 'transparent' : '#e0d0c0',
        },
      )
      for (const l of doc.layers)
        doc.updateLayer(l.id, {
          blend: pick(blends),
          opacity: Math.round(rand() * 10) / 10,
          visible: rand() > 0.2,
        })
      renderer.attach(doc)
      for (let step = 0; step < 12; step++) {
        const i = Math.floor(rand() * doc.layers.length)
        const x = Math.floor(rand() * 14) - 2,
          y = Math.floor(rand() * 11) - 2
        const w = 1 + Math.floor(rand() * 6),
          h = 1 + Math.floor(rand() * 6)
        const r = Math.floor(rand() * 256),
          g = Math.floor(rand() * 256),
          b = Math.floor(rand() * 256)
        const a = (Math.floor(rand() * 4) + 1) / 4
        const erase = rand() < 0.25
        fill(
          fake(doc, i),
          erase ? '#000000' : `rgba(${r}, ${g}, ${b}, ${a})`,
          x,
          y,
          w,
          h,
          erase ? 'destination-out' : 'source-over',
        )
        const change = doc.markPixels(doc.layers[i].id, {
          x,
          y,
          width: w,
          height: h,
        })
        if (change?.kind === 'pixels') renderer.invalidate(change.rect)
        if (rand() < 0.1) {
          doc.updateLayer(doc.layers[i].id, {
            opacity: Math.round(rand() * 10) / 10,
          })
          renderer.invalidate()
        }
        if (rand() < 0.4) scheduler.run()
      }
      renderer.flush()
      expect(Array.from(display.data), `seed ${seed}`).toEqual(
        Array.from(fullComposite(doc).data),
      )
    }
  })
})

describe('scheduling', () => {
  it('merges invalidations before a frame into one rectangle', () => {
    const { doc, display, scheduler, renderer } = setup()
    renderer.attach(doc)
    display.ctx.calls.length = 0
    renderer.invalidate({ x: 1, y: 1, width: 2, height: 2 })
    renderer.invalidate({ x: 6, y: 4, width: 2, height: 3 })
    expect(scheduler.pending).toBe(1)
    scheduler.run()
    expect(display.ctx.calls).toContain('clearRect 1,1,7,6')
  })

  it('schedules only one frame at a time', () => {
    const { doc, scheduler, renderer } = setup()
    renderer.attach(doc)
    for (let i = 0; i < 50; i++) renderer.invalidate()
    expect(scheduler.pending).toBe(1)
  })

  it('schedules nothing for empty or outside rectangles, or without a document', () => {
    const { doc, scheduler, renderer } = setup()
    renderer.invalidate()
    expect(scheduler.pending).toBe(0)
    renderer.attach(doc)
    renderer.invalidate({ x: 50, y: 50, width: 3, height: 3 })
    renderer.invalidate({ x: 1, y: 1, width: 0, height: 3 })
    expect(scheduler.pending).toBe(0)
  })

  it('clips fractional rectangles outward to whole pixels', () => {
    const { doc, display, scheduler, renderer } = setup()
    renderer.attach(doc)
    display.ctx.calls.length = 0
    renderer.invalidate({ x: -1.5, y: 2.2, width: 3, height: 1.1 })
    scheduler.run()
    expect(display.ctx.calls).toContain('clearRect 0,2,2,2')
  })

  it('turns every invalidation into a full one in full-frame mode', () => {
    const { doc, display, scheduler, renderer } = setup(
      2,
      {},
      { fullFrames: true },
    )
    renderer.attach(doc)
    display.ctx.calls.length = 0
    renderer.invalidate({ x: 1, y: 1, width: 1, height: 1 })
    scheduler.run()
    expect(display.ctx.calls).toContain('clearRect 0,0,12,9')
  })

  it('flush draws pending work now and cancels the frame', () => {
    const { doc, display, scheduler, renderer } = setup()
    renderer.attach(doc)
    fill(fake(doc, 0), '#00ff00', 0, 0, 1, 1)
    renderer.invalidate({ x: 0, y: 0, width: 1, height: 1 })
    renderer.flush()
    expect(scheduler.pending).toBe(0)
    expect(Array.from(display.data.subarray(0, 4))).toEqual([0, 255, 0, 255])
  })
})

describe('attach', () => {
  it('cancels the frame and drops the previous pending rectangle', () => {
    const a = setup()
    a.renderer.attach(a.doc)
    a.renderer.invalidate({ x: 0, y: 0, width: 2, height: 2 })
    const other = DocumentState.fromLayers(meta({ id: 'b' }), [
      { id: 'x', props: props(), raster: a.factory.create(12, 9) },
    ])
    a.renderer.attach(other)
    expect(a.scheduler.pending).toBe(0)
    a.display.ctx.calls.length = 0
    a.renderer.flush()
    expect(a.display.ctx.calls).toEqual([])
  })

  it('resizes the display only when the size changes and renders at once', () => {
    const { doc, factory, display, renderer } = setup(1, {
      background: 'transparent',
    })
    renderer.attach(doc)
    expect([display.width, display.height]).toEqual([12, 9])
    expect(factory.displayBytes).toBe(12 * 9 * 4)
    expect(display.classList.contains('alpha-grid')).toBe(true)
    fill(fake(doc, 0), '#ff0000', 0, 0, 1, 1)
    const buffer = display.data
    renderer.attach(doc)
    // Same size: the backing store is kept, and the new pixels are already drawn.
    expect(display.data).toBe(buffer)
    expect(Array.from(display.data.subarray(0, 4))).toEqual([255, 0, 0, 255])
  })

  it('attach(null) clears the display', () => {
    const { doc, display, renderer } = setup(1)
    renderer.attach(doc)
    renderer.attach(null)
    expect(Array.from(display.data.subarray(0, 4))).toEqual([0, 0, 0, 0])
  })
})

describe('previews', () => {
  it('are reused until the layer version changes', () => {
    const { doc, renderer, factory } = setup()
    renderer.attach(doc)
    const a = renderer.preview('l0', 6)
    expect(renderer.preview('l0', 6)).toBe(a)
    expect(renderer.counters().encodes).toBe(1)
    fill(fake(doc, 0), '#ff0000', 0, 0, 12, 9)
    doc.markPixels('l0', { x: 0, y: 0, width: 12, height: 9 })
    expect(renderer.preview('l0', 6)).not.toBe(a)
    expect(renderer.counters().encodes).toBe(2)
    // Preview canvases are temporary and released at once.
    expect(factory.live).toBe(2)
  })

  it('reuse the document preview until the visual version changes', () => {
    const { doc, renderer } = setup()
    renderer.attach(doc)
    const a = renderer.preview(undefined, 6)
    doc.updateMeta({ title: 'Renamed' })
    doc.setActive('l0')
    expect(renderer.preview(undefined, 6)).toBe(a)
    expect(renderer.counters().encodes).toBe(1)
    doc.updateLayer('l1', { opacity: 0.5 })
    renderer.preview(undefined, 6)
    expect(renderer.counters().encodes).toBe(2)
  })

  it('use PNG for layers and transparent documents, JPEG otherwise', () => {
    const opaque = setup()
    opaque.renderer.attach(opaque.doc)
    expect(opaque.renderer.preview(undefined, 6)).toMatch(/^data:image\/jpeg/)
    expect(opaque.renderer.preview('l0', 6)).toMatch(/^data:image\/png/)
    const clear = setup(1, { background: 'transparent' })
    clear.renderer.attach(clear.doc)
    expect(clear.renderer.preview(undefined, 6)).toMatch(/^data:image\/png/)
  })

  it('are removed by evict, attach and dispose', () => {
    const { doc, renderer } = setup()
    renderer.attach(doc)
    renderer.preview('l0', 6)
    renderer.preview('l1', 6)
    renderer.preview(undefined, 6)
    expect(renderer.cacheSize()).toBe(3)
    renderer.evict('l0')
    expect(renderer.cacheSize()).toBe(2)
    renderer.attach(doc)
    expect(renderer.cacheSize()).toBe(0)
    renderer.preview('l1', 6)
    renderer.dispose()
    expect(renderer.cacheSize()).toBe(0)
  })

  it('never hold more than two widths per layer plus two for the document', () => {
    const { doc, renderer } = setup(2)
    renderer.attach(doc)
    for (const w of [4, 5, 6, 7, 8]) {
      renderer.preview('l0', w)
      renderer.preview('l1', w)
      renderer.preview(undefined, w)
    }
    expect(renderer.cacheSize()).toBeLessThanOrEqual(2 * 2 + 2)
  })

  it('drop entries of layers that left the document', () => {
    const { doc, renderer } = setup(2)
    renderer.attach(doc)
    renderer.preview('l0', 6)
    doc.removeLayer('l0').removed.raster.release()
    renderer.preview('l1', 6)
    expect(renderer.cacheSize()).toBe(1)
  })
})

describe('the size of a preview', () => {
  const sizeOf = (url: string) => /,(\d+x\d+):/.exec(url)![1]

  it('is the shape of the canvas, also when that is very tall', () => {
    const { doc, renderer } = setup(1, { width: 8, height: 40 })
    renderer.attach(doc)
    expect(sizeOf(renderer.preview(undefined, 36))).toBe('14x72')
    expect(sizeOf(renderer.preview('l0', 36))).toBe('14x72')
  })

  it('leaves hidden layers out', () => {
    const { doc, renderer } = setup()
    renderer.attach(doc)
    const before = renderer.preview(undefined, 6)
    fill(fake(doc, 1), '#ff0000', 0, 0, 12, 9)
    doc.updateLayer('l1', { visible: false })
    expect(renderer.preview(undefined, 6)).toBe(before)
  })

  it('releases its canvas when making the image fails', () => {
    const { doc, renderer, factory } = setup()
    renderer.attach(doc)
    const { live } = factory
    const { created } = factory.fake
    const push = created.push.bind(created)
    created.push = (canvas) => {
      canvas.toDataURL = () => {
        throw new Error('No image')
      }
      return push(canvas)
    }
    expect(() => renderer.preview(undefined, 6)).toThrow('No image')
    expect(factory.live).toBe(live)
    created.push = push
    expect(renderer.preview(undefined, 6)).toMatch(/^data:/)
  })
})

describe('counters and instrumentation', () => {
  it('report frames, composited pixels and encodes', () => {
    const { doc, scheduler, renderer } = setup(2)
    renderer.attach(doc)
    const start = renderer.counters()
    renderer.invalidate({ x: 0, y: 0, width: 3, height: 2 })
    scheduler.run()
    expect(renderer.counters()).toEqual({
      frames: start.frames + 1,
      compositedPixels: start.compositedPixels + 3 * 2 * 2,
      encodes: 0,
    })
  })

  it('write no performance entries when instrumentation is off', () => {
    const { doc, scheduler, renderer } = setup()
    renderer.attach(doc)
    renderer.invalidate()
    scheduler.run()
    renderer.markStats({ x: 1 })
    expect(performance.getEntriesByName('inkspace:composite')).toHaveLength(0)
    expect(performance.getEntriesByName('inkspace:stats')).toHaveLength(0)
  })

  it('measure each frame when on and clear their entries after 2000', () => {
    const { doc, scheduler, renderer } = setup(1, {}, { instrument: true })
    renderer.attach(doc)
    renderer.invalidate()
    scheduler.run()
    // One measure for the full draw on attach, one for the frame.
    expect(performance.getEntriesByName('inkspace:composite')).toHaveLength(2)
    renderer.markStats({ live: 1 })
    expect(performance.getEntriesByName('inkspace:stats')).toHaveLength(1)
    for (let i = 0; i < 2100; i++) {
      renderer.invalidate({ x: 0, y: 0, width: 1, height: 1 })
      scheduler.run()
    }
    expect(
      performance.getEntriesByName('inkspace:composite').length,
    ).toBeLessThanOrEqual(2000)
  })
})

describe('dispose', () => {
  it('cancels the frame and ignores later invalidations', () => {
    const { doc, scheduler, renderer } = setup()
    renderer.attach(doc)
    renderer.invalidate()
    renderer.dispose()
    expect(scheduler.pending).toBe(0)
    renderer.invalidate()
    expect(scheduler.pending).toBe(0)
  })
})
