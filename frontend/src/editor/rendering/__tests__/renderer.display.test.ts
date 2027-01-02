import { describe, expect, it } from 'vitest'
import { DocumentState, type Background } from '../../document/document-state'
import { fakeRasterFactory } from '../../test-support/fake-rasters'
import {
  asCanvas,
  asContainer,
  asContext,
  canvasContainer,
  pixelCanvas,
  type PixelCanvas,
} from '../../test-support/pixel-canvas'
import { manualScheduler } from '../../test-support/scheduling'
import { compositeRegion } from '../compositor'
import { Renderer, type RendererOptions } from '../renderer'

const size = { width: 12, height: 9 }

function documentOf(
  factory: ReturnType<typeof fakeRasterFactory>,
  background: Background = '#ffffff',
) {
  const raster = factory.create(size.width, size.height)
  raster.ctx.fillStyle = '#cc2233'
  raster.ctx.fillRect(2, 3, 5, 4)
  return DocumentState.fromLayers(
    { id: 'doc', title: 'T', dpi: 96, background, ...size },
    [
      {
        id: 'l1',
        raster,
        props: {
          name: 'L',
          visible: true,
          opacity: 1,
          locked: false,
          blend: 'source-over',
        },
      },
    ],
  )
}

function setup(options: Partial<RendererOptions> = {}) {
  const factory = fakeRasterFactory()
  const container = canvasContainer()
  const scheduler = manualScheduler()
  const start = () =>
    new Renderer(asContainer(container), {
      factory,
      scheduler,
      createDisplay: () => asCanvas(pixelCanvas(1, 1)),
      ...options,
    })
  return { factory, container, scheduler, start }
}

describe('the display', () => {
  it('makes one canvas in its container', () => {
    const { factory, container, start } = setup()
    const renderer = start()
    expect(container.children).toHaveLength(1)
    renderer.attach(documentOf(factory))
    expect(container.children).toHaveLength(1)
    expect(container.children[0].width).toBe(12)
  })

  it('without a 2D context starting fails and leaves the container empty', () => {
    const { container, start } = setup({
      createDisplay: () =>
        asCanvas(Object.assign(pixelCanvas(1, 1), { getContext: () => null })),
    })
    expect(start).toThrow('Canvas 2D not available')
    expect(container.children).toEqual([])
  })

  it('disposing removes and frees the canvas', () => {
    const { factory, container, start } = setup()
    const renderer = start()
    renderer.attach(documentOf(factory))
    const [canvas] = container.children
    renderer.dispose()
    expect(container.children).toEqual([])
    expect([canvas.width, canvas.height]).toEqual([0, 0])
    expect(factory.displayBytes).toBe(0)
  })

  it('a second renderer in the same container works, and the first one does nothing any more', () => {
    const { factory, container, scheduler, start } = setup()
    const first = start()
    const document = documentOf(factory)
    first.attach(document)
    first.invalidate()
    first.dispose()
    const second = start()
    second.attach(document)
    expect(container.children).toHaveLength(1)
    const [canvas] = container.children
    const shown = canvas.data.slice()
    const { length } = canvas.ctx.calls
    first.invalidate()
    first.backgroundChanged()
    first.flush()
    first.dispose()
    scheduler.run()
    expect(container.children).toEqual([canvas])
    expect(canvas.ctx.calls).toHaveLength(length)
    expect(canvas.data).toEqual(shown)
  })

  it('reads the color with all changes up to now', () => {
    const { factory, start } = setup()
    const renderer = start()
    const document = documentOf(factory)
    renderer.attach(document)
    expect([...renderer.pixel(3, 4)]).toEqual([0xcc, 0x22, 0x33, 255])
    const { ctx } = document.layers[0].raster
    ctx.fillStyle = '#00ff00'
    ctx.fillRect(3, 4, 1, 1)
    renderer.invalidate({ x: 3, y: 4, width: 1, height: 1 })
    expect([...renderer.pixel(3, 4)]).toEqual([0, 255, 0, 255])
  })
})

describe('exchanging the display', () => {
  // Cuts at the left and the top, adds at the right and the bottom.
  const next = { x: 3, y: 2, width: 11, height: 10 }
  function shown(background?: Background, bounds = next) {
    const kit = setup()
    const renderer = kit.start()
    const document = documentOf(kit.factory, background)
    renderer.attach(document)
    // The layer after the change, with something in the added area.
    const moved = kit.factory.create(bounds.width, bounds.height)
    moved.ctx.fillStyle = '#cc2233'
    moved.ctx.fillRect(2 - bounds.x, 3 - bounds.y, 5, 4)
    moved.ctx.fillStyle = '#2244ee'
    moved.ctx.fillRect(size.width - bounds.x, 0, 1, 2)
    const layers = document.layers.map((layer) => ({ ...layer, raster: moved }))
    const prepare = () =>
      renderer.prepare(bounds, layers, document.meta.background)
    return { ...kit, renderer, document, layers, prepare }
  }

  it('prepares without touching the canvas on screen', () => {
    const { container, prepare } = shown()
    const [canvas] = container.children
    const before = canvas.data.slice()
    const { length } = canvas.ctx.calls
    prepare()
    expect(container.children).toEqual([canvas])
    expect(canvas.ctx.calls).toHaveLength(length)
    expect(canvas.data).toEqual(before)
  })

  function fullDrawing({ layers, document }: ReturnType<typeof shown>) {
    const { width, height } = layers[0].raster
    const canvas = pixelCanvas(width, height)
    const area = { x: 0, y: 0, width, height }
    const { background } = document.meta
    compositeRegion(asContext(canvas.ctx), layers, background, area)
    return canvas.data
  }
  const pictureOf = ({ prepare }: ReturnType<typeof shown>) =>
    (prepare().canvas as unknown as PixelCanvas).data

  it('the prepared picture equals a full drawing', () => {
    for (const background of ['#ffffff', 'transparent'] as const)
      for (const bounds of [
        next,
        { x: 2, y: 1, width: 6, height: 7 },
        { x: -2, y: -3, width: 17, height: 15 },
      ]) {
        const kit = shown(background, bounds)
        expect(pictureOf(kit)).toEqual(fullDrawing(kit))
      }
  })

  it('draws no layer when the new canvas shows only a part of the screen', () => {
    const drawnFor = (bounds: typeof next) => {
      const { renderer, prepare } = shown('#ffffff', bounds)
      const before = renderer.counters().compositedPixels
      prepare()
      return renderer.counters().compositedPixels - before
    }
    expect(drawnFor({ x: 2, y: 1, width: 6, height: 7 })).toBe(0)
    expect(drawnFor(next)).toBe(11 * 10)
  })

  it('draws the layers when the screen is not up to date', () => {
    const inside = { x: 2, y: 1, width: 6, height: 7 }
    const waiting = shown('#ffffff', inside)
    const { ctx } = waiting.layers[0].raster
    ctx.fillStyle = '#00ff00'
    ctx.fillRect(1, 1, 2, 2)
    waiting.renderer.invalidate({ x: 4, y: 3, width: 2, height: 2 })
    expect(pictureOf(waiting)).toEqual(fullDrawing(waiting))

    const lost = shown('#ffffff', inside)
    const [canvas] = lost.container.children
    canvas.data.fill(0)
    Object.assign(canvas.ctx, { isContextLost: () => true })
    expect(pictureOf(lost)).toEqual(fullDrawing(lost))
  })

  it('swapping and going back allocates nothing and shows the earlier canvas', () => {
    const { factory, container, renderer, prepare } = shown()
    const [canvas] = container.children
    const before = canvas.data.slice()
    const prepared = prepare()
    const made = factory.fake.count()
    const exchange = renderer.swap(prepared)
    expect(container.children).toEqual([prepared.canvas])
    exchange.goBack()
    expect(container.children).toEqual([canvas])
    expect(canvas.data).toEqual(before)
    expect(factory.fake.count()).toBe(made)
    prepared.release()
    // Drawing goes on where it was.
    expect([...renderer.pixel(3, 4)]).toEqual([0xcc, 0x22, 0x33, 255])
  })

  it('a waiting redraw is dropped by the swap, and kept by going back', () => {
    const { container, scheduler, renderer, prepare } = shown()
    renderer.invalidate()
    renderer.swap(prepare()).goBack()
    expect(scheduler.pending).toBe(1)
    const prepared = prepare()
    renderer.swap(prepared).finish()
    expect(scheduler.pending).toBe(0)
    const { length } = container.children[0].ctx.calls
    scheduler.run()
    expect(container.children[0].ctx.calls).toHaveLength(length)
  })

  it('the prepared display is counted until it is shown or released, never twice', () => {
    const { factory, renderer, prepare } = shown()
    const { live, liveBytes, displayBytes } = factory
    const bytes = next.width * next.height * 4
    prepare().release()
    expect([factory.live, factory.liveBytes]).toEqual([live, liveBytes])
    const prepared = prepare()
    expect(factory.liveBytes).toBe(liveBytes + bytes)
    expect(factory.displayBytes).toBe(displayBytes)
    renderer.swap(prepared).finish()
    expect([factory.live, factory.liveBytes]).toEqual([live, liveBytes])
    expect(factory.displayBytes).toBe(bytes)
    prepared.release()
    expect([factory.live, factory.liveBytes]).toEqual([live, liveBytes])
  })

  it('a prepared display that cannot be drawn is released', () => {
    const { factory, prepare, layers } = shown()
    const { live } = factory
    layers[0].raster.release()
    expect(prepare).toThrow('released')
    expect(factory.live).toBe(live - 1)
  })

  it('keeps the checkerboard', () => {
    const { container, renderer, prepare } = shown('transparent')
    renderer.swap(prepare()).finish()
    expect(container.children[0].classList.contains('alpha-grid')).toBe(true)
    const white = shown()
    white.renderer.swap(white.prepare()).finish()
    expect(white.container.children[0].classList.contains('alpha-grid')).toBe(
      false,
    )
  })

  it('after 25 exchanges one canvas is left, all others have no pixels, and documents are drawn on the present one', () => {
    const { factory, container, renderer, document, prepare } = shown()
    const earlier = new Set(container.children)
    for (let i = 0; i < 25; i++) {
      renderer.swap(prepare()).finish()
      expect(container.children).toHaveLength(1)
      earlier.add(container.children[0])
    }
    const [present] = container.children
    earlier.delete(present)
    expect(earlier.size).toBe(25)
    for (const { width, height } of earlier)
      expect([width, height]).toEqual([0, 0])
    renderer.attach(document)
    expect(container.children).toEqual([present])
    expect([...renderer.pixel(3, 4)]).toEqual([0xcc, 0x22, 0x33, 255])
    renderer.attach(null)
    expect(factory.displayBytes).toBe(0)
    renderer.attach(documentOf(factory, '#336699'))
    expect([...renderer.pixel(0, 0)]).toEqual([0x33, 0x66, 0x99, 255])
  })
})
