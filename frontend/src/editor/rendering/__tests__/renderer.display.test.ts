import { describe, expect, it } from 'vitest'
import { DocumentState, type Background } from '../../document/document-state'
import { fakeRasterFactory } from '../../test-support/fake-rasters'
import {
  asCanvas,
  asContainer,
  canvasContainer,
  pixelCanvas,
} from '../../test-support/pixel-canvas'
import { manualScheduler } from '../../test-support/scheduling'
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
