import { describe, expect, it } from 'vitest'
import { cutStrips } from '../../document/canvas-bounds'
import type { Rect } from '../../geometry'
import { fakeRasterFactory } from '../../test-support/fake-rasters'
import { seeded } from '../../test-support/seeded-random'
import { copyPixels, cutPixels } from '../cut-pixels'
import type { RasterFactory, RasterSurface } from '../raster-factory'

const canvas = { width: 9, height: 7 }
const whole = { x: 0, y: 0, ...canvas }
const strips = cutStrips(canvas, { x: 2, y: 1, width: 4, height: 3 })

type Rasters = RasterFactory &
  Pick<ReturnType<typeof fakeRasterFactory>, 'fake'>
const pixelsOf = ({ canvas }: RasterSurface) =>
  (canvas as unknown as { data: Uint8ClampedArray }).data

function layerOf(
  rasters: Rasters,
  id: string,
  random: () => number,
  painted: Rect | null = whole,
) {
  const raster = rasters.create(canvas.width, canvas.height)
  const data = pixelsOf(raster)
  if (painted)
    for (let y = painted.y; y < painted.y + painted.height; y++)
      for (let x = painted.x; x < painted.x + painted.width; x++) {
        const at = (y * canvas.width + x) * 4
        const alpha = Math.floor(random() * 256)
        // A transparent pixel has no color in a canvas.
        if (alpha)
          data.set([random() * 255, random() * 255, random() * 255, alpha], at)
      }
  return { id, raster, painted }
}
const isCut = (x: number, y: number) =>
  strips.some(
    (s) => x >= s.x && y >= s.y && x < s.x + s.width && y < s.y + s.height,
  )

describe('cut pixels', () => {
  it('restores strips at their place in every layer', () => {
    const rasters = fakeRasterFactory()
    const random = seeded(7)
    const layers = ['a', 'b', 'c'].map((id) => layerOf(rasters, id, random))
    const cut = cutPixels(rasters, layers, strips)
    for (const { id, raster } of layers) {
      const target = rasters.create(canvas.width, canvas.height)
      cut.restore(id, target)
      const [before, after] = [pixelsOf(raster), pixelsOf(target)]
      for (let y = 0; y < canvas.height; y++)
        for (let x = 0; x < canvas.width; x++) {
          const at = (y * canvas.width + x) * 4
          expect([...after.subarray(at, at + 4)]).toEqual(
            isCut(x, y) ? [...before.subarray(at, at + 4)] : [0, 0, 0, 0],
          )
        }
    }
  })

  it('copies nothing outside the painted area', () => {
    const rasters = fakeRasterFactory()
    const random = seeded(8)
    const layers = [
      layerOf(rasters, 'empty', random, null),
      layerOf(rasters, 'kept', random, { x: 3, y: 2, width: 2, height: 1 }),
      // Reaches 1 px into the strip on the left.
      layerOf(rasters, 'edge', random, { x: 1, y: 2, width: 3, height: 2 }),
    ]
    const { live, liveBytes } = rasters
    const cut = cutPixels(rasters, layers, strips)
    expect(cut.count).toBe(1)
    expect(cut.bytes).toBe(1 * 2 * 4)
    expect(rasters.live - live).toBe(cut.count)
    expect(rasters.liveBytes - liveBytes).toBe(cut.bytes)
    cut.release()
    cut.release()
    expect([cut.count, cut.bytes]).toEqual([0, 0])
    expect([rasters.live, rasters.liveBytes]).toEqual([live, liveBytes])
  })

  it('releases everything when the n-th strip fails', () => {
    for (let strip = 1; strip <= strips.length * 2; strip++) {
      const rasters = fakeRasterFactory({ failOn: 2 + strip })
      const layers = ['a', 'b'].map((id) => layerOf(rasters, id, seeded(9)))
      expect(() => cutPixels(rasters, layers, strips)).toThrow(
        'Not enough memory',
      )
      expect(rasters.live).toBe(2)
    }
  })

  it('leaves the state of the target context as it was', () => {
    const rasters = fakeRasterFactory()
    const { raster } = layerOf(rasters, 'a', seeded(10))
    const target = rasters.create(canvas.width, canvas.height)
    target.ctx.globalAlpha = 0.25
    target.ctx.globalCompositeOperation = 'multiply'
    copyPixels(raster, whole, target, { x: 0, y: 0 })
    expect(pixelsOf(target)).toEqual(pixelsOf(raster))
    expect(target.ctx.globalAlpha).toBe(0.25)
    expect(target.ctx.globalCompositeOperation).toBe('multiply')
  })
})
