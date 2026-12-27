import { describe, expect, it } from 'vitest'
import { DocumentState, type DocumentMeta } from '../../document/document-state'
import { fakeRasterFactory } from '../../test-support/fake-rasters'
import { type PixelCanvas } from '../../test-support/pixel-canvas'
import { DocumentPreviews } from '../document-previews'

function setup(count = 2, meta: Partial<DocumentMeta> = {}) {
  const factory = fakeRasterFactory()
  const size = { width: 12, height: 9, ...meta }
  const doc = DocumentState.fromLayers(
    { id: 'doc', title: 'T', dpi: 96, background: '#ffffff', ...size },
    Array.from({ length: count }, (_, i) => ({
      id: `l${i}`,
      props: {
        name: 'L',
        visible: true,
        opacity: 1,
        locked: false,
        blend: 'source-over' as const,
      },
      raster: factory.create(size.width, size.height),
    })),
  )
  let made = 0
  const previews = new DocumentPreviews(doc, factory, () => made++)
  return { factory, doc, previews, made: () => made }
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

describe('previews', () => {
  it('are reused until the layer version changes', () => {
    const { doc, previews, factory, made } = setup()
    const a = previews.image('l0', 6)
    expect(previews.image('l0', 6)).toBe(a)
    expect(made()).toBe(1)
    fill(fake(doc, 0), '#ff0000', 0, 0, 12, 9)
    doc.markPixels('l0', { x: 0, y: 0, width: 12, height: 9 })
    expect(previews.image('l0', 6)).not.toBe(a)
    expect(made()).toBe(2)
    // Preview canvases are temporary and released at once.
    expect(factory.live).toBe(2)
  })

  it('reuse the document preview until the visual version changes', () => {
    const { doc, previews, made } = setup()
    const a = previews.image(undefined, 6)
    doc.updateMeta({ title: 'Renamed' })
    doc.setActive('l0')
    expect(previews.image(undefined, 6)).toBe(a)
    expect(made()).toBe(1)
    doc.updateLayer('l1', { opacity: 0.5 })
    previews.image(undefined, 6)
    expect(made()).toBe(2)
  })

  it('use PNG for layers and transparent documents, JPEG otherwise', () => {
    const opaque = setup()
    expect(opaque.previews.image(undefined, 6)).toMatch(/^data:image\/jpeg/)
    expect(opaque.previews.image('l0', 6)).toMatch(/^data:image\/png/)
    const clear = setup(1, { background: 'transparent' })
    expect(clear.previews.image(undefined, 6)).toMatch(/^data:image\/png/)
  })

  it('are removed by evict and clear', () => {
    const { previews } = setup()
    previews.image('l0', 6)
    previews.image('l1', 6)
    previews.image(undefined, 6)
    expect(previews.size).toBe(3)
    previews.evict('l0')
    expect(previews.size).toBe(2)
    previews.clear()
    expect(previews.size).toBe(0)
  })

  it('never hold more than two widths per layer plus two for the document', () => {
    const { previews } = setup(2)
    for (const w of [4, 5, 6, 7, 8]) {
      previews.image('l0', w)
      previews.image('l1', w)
      previews.image(undefined, w)
    }
    expect(previews.size).toBeLessThanOrEqual(2 * 2 + 2)
  })

  it('drop entries of layers that left the document', () => {
    const { doc, previews } = setup(2)
    previews.image('l0', 6)
    doc.removeLayer('l0').removed.raster.release()
    previews.image('l1', 6)
    expect(previews.size).toBe(1)
  })
})

describe('the size of a preview', () => {
  const sizeOf = (url: string) => /fake-(\d+x\d+)-/.exec(url)![1]

  it('is the shape of the canvas, also when that is very tall', () => {
    const { previews } = setup(1, { width: 8, height: 40 })
    expect(sizeOf(previews.image(undefined, 36))).toBe('14x72')
    expect(sizeOf(previews.image('l0', 36))).toBe('14x72')
  })

  it('leaves hidden layers out', () => {
    const { doc, previews } = setup()
    const before = previews.image(undefined, 6)
    fill(fake(doc, 1), '#ff0000', 0, 0, 12, 9)
    doc.updateLayer('l1', { visible: false })
    expect(previews.image(undefined, 6)).toBe(before)
  })

  it('releases its canvas when making the image fails', () => {
    const { previews, factory } = setup()
    const { live } = factory
    const { created } = factory.fake
    const push = created.push.bind(created)
    created.push = (canvas) => {
      canvas.toDataURL = () => {
        throw new Error('No image')
      }
      return push(canvas)
    }
    expect(() => previews.image(undefined, 6)).toThrow('No image')
    expect(factory.live).toBe(live)
    created.push = push
    expect(previews.image(undefined, 6)).toMatch(/^data:/)
  })
})
