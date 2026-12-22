import {
  createRasterFactory,
  type RasterFactory,
} from '../raster/raster-factory'
import {
  asCanvas,
  asContext,
  pixelCanvas,
  type PixelCanvas,
} from './pixel-canvas'

export interface FakeCanvasOptions {
  // 1-based index of the allocation that fails to get a context.
  failOn?: number
  // 1-based index of the allocation whose probe read comes back empty.
  probeFailOn?: number
}

// A canvas source for `createRasterFactory` that builds pixel canvases and
// can fail chosen allocations. `created` lists every canvas handed out.
export function fakeCanvasSource(options: FakeCanvasOptions = {}) {
  let count = 0
  const created: PixelCanvas[] = []
  const source = (width: number, height: number) => {
    count++
    if (options.failOn === count) return null
    const c = pixelCanvas(width, height)
    if (options.probeFailOn === count) c.ctx.failReads = true
    created.push(c)
    return { canvas: asCanvas(c), ctx: asContext(c.ctx) }
  }
  return { source, created, count: () => count }
}

export function fakeRasterFactory(
  options: FakeCanvasOptions & { budget?: number } = {},
): RasterFactory & { fake: ReturnType<typeof fakeCanvasSource> } {
  const fake = fakeCanvasSource(options)
  const factory = createRasterFactory({
    budget: options.budget ?? 64 * 1024 * 1024,
    createCanvas: fake.source,
  })
  return Object.assign(factory, { fake })
}
