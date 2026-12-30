import { describe, expect, it, vi } from 'vitest'
import type { Rect } from '../../geometry'
import { fakeRasterFactory } from '../../test-support/fake-rasters'
import { PixelContext } from '../../test-support/pixel-canvas'
import { toNewLayer } from '../../engine/document-conversion'
import { DocumentState, type NewLayer } from '../document-state'
import { normalizeLayer } from '../drawing-document'

const size = { width: 8, height: 6 }
const whole: Rect = { x: 0, y: 0, ...size }
const area: Rect = { x: 2, y: 1, width: 3, height: 2 }

function open(painted?: Rect | null) {
  const rasters = fakeRasterFactory()
  const raster = () => rasters.create(size.width, size.height)
  const layer = (id: string, known: Partial<NewLayer> = {}): NewLayer => ({
    id,
    props: {
      name: id,
      visible: true,
      opacity: 1,
      locked: false,
      blend: 'source-over',
    },
    raster: raster(),
    ...known,
  })
  const document = DocumentState.fromLayers(
    { id: 'doc', title: 'Study', ...size, dpi: 96, background: '#ffffff' },
    [layer('a', painted === undefined ? {} : { painted })],
  )
  return { document, raster, layer, paintedOf: paintedIn(document) }
}
const paintedIn = (document: DocumentState) => (id: string) =>
  document.layers.find((layer) => layer.id === id)!.painted

describe('painted areas', () => {
  it('without a stated area the whole canvas counts', () => {
    const { document, raster, layer, paintedOf } = open(null)
    expect(paintedOf('a')).toBeNull()
    document.replaceRaster('a', raster())
    expect(paintedOf('a')).toEqual(whole)
    document.insertLayer(layer('b'), 1)
    expect(paintedOf('b')).toEqual(whole)
  })

  it('a new layer is empty', () => {
    const { document, layer, paintedOf } = open()
    document.insertLayer(layer('b', { painted: null }), 1)
    expect(paintedOf('b')).toBeNull()
  })

  it('a loaded layer is empty only if its file has no picture', () => {
    const { raster } = open()
    const loaded = (png: string) => {
      const { document } = open()
      const { layer } = {
        layer: normalizeLayer({
          id: 'loaded',
          name: 'Loaded',
          visible: true,
          opacity: 1,
          png,
        }),
      }
      document.insertLayer(toNewLayer(layer, raster()), 1)
      return paintedIn(document)('loaded')
    }
    expect(loaded('')).toBeNull()
    expect(loaded('data:image/png;base64,AAAA')).toEqual(whole)
  })

  it('a stroke extends the area by its region inside the canvas', () => {
    const { document, paintedOf } = open(null)
    document.markPixels('a', { x: 6, y: 4, width: 10, height: 10 })
    expect(paintedOf('a')).toEqual({ x: 6, y: 4, width: 2, height: 2 })
    document.markPixels('a', { x: 1, y: 2, width: 1, height: 1 })
    expect(paintedOf('a')).toEqual({ x: 1, y: 2, width: 7, height: 4 })
    document.markPixels('a', { x: 50, y: 50, width: 1, height: 1 })
    expect(paintedOf('a')).toEqual({ x: 1, y: 2, width: 7, height: 4 })
  })

  it('undo of a stroke returns to the area from before it', () => {
    const { document, raster, paintedOf } = open(area)
    document.markPixels('a', whole)
    document.replaceRaster('a', raster(), { restore: true, painted: area })
    expect(paintedOf('a')).toEqual(area)
    document.replaceRaster('a', raster(), { restore: true, painted: null })
    expect(paintedOf('a')).toBeNull()
  })

  it('a duplicate has the area of its source, and each changes alone', () => {
    const { document, layer, paintedOf } = open(area)
    document.insertLayer(layer('copy', { painted: paintedOf('a') }), 1)
    expect(paintedOf('copy')).toEqual(area)
    document.markPixels('copy', whole)
    expect(paintedOf('copy')).toEqual(whole)
    expect(paintedOf('a')).toEqual(area)
  })

  it('an area that reaches beyond the canvas breaks the document rules', () => {
    const { document } = open(area)
    document.checkInvariants()
    Object.assign(document.layers[0], {
      painted: { ...area, width: size.width },
    })
    expect(() => document.checkInvariants()).toThrow('painted area')
  })

  it('never reads pixels', () => {
    const { document, raster, layer } = open(null)
    const rasters = [raster(), raster()]
    const added = layer('b', { painted: area })
    const reads = vi
      .spyOn(PixelContext.prototype, 'getImageData')
      .mockImplementation(() => {
        throw new Error('Pixels were read')
      })
    try {
      document.insertLayer(added, 1)
      document.markPixels('a', area)
      document.replaceRaster('a', rasters[0])
      document.replaceRaster('b', rasters[1], { painted: null })
      document.checkInvariants()
    } finally {
      reads.mockRestore()
    }
  })
})
