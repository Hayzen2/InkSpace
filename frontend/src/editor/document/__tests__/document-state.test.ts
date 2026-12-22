import { describe, it, expect } from 'vitest'
import {
  DocumentState,
  InvariantError,
  type DocumentMeta,
} from '../document-state'
import type { LayerProps } from '../drawing-document'
import { fakeRasterFactory } from '../../test-support/pixel-canvas'

const meta: DocumentMeta = {
  id: 'doc',
  title: 'Study',
  width: 8,
  height: 6,
  dpi: 96,
  background: '#ffffff',
}
const props = (name: string, extra: Partial<LayerProps> = {}): LayerProps => ({
  name,
  visible: true,
  opacity: 1,
  locked: false,
  blend: 'source-over',
  ...extra,
})

function make(count = 3, extra: Partial<LayerProps>[] = []) {
  const factory = fakeRasterFactory()
  const doc = DocumentState.fromLayers(
    meta,
    Array.from({ length: count }, (_, i) => ({
      id: `l${i}`,
      props: props(`Layer ${i + 1}`, extra[i]),
      raster: factory.create(meta.width, meta.height),
    })),
  )
  return { doc, factory, check: () => doc.checkInvariants(factory) }
}

describe('DocumentState creation', () => {
  it('makes the top layer active', () => {
    const { doc, check } = make()
    expect(doc.activeLayer.id).toBe('l2')
    check()
  })

  it('rejects invalid documents', () => {
    const f = fakeRasterFactory()
    const layer = () => ({ id: 'a', props: props('A'), raster: f.create(8, 6) })
    expect(() => DocumentState.fromLayers(meta, [])).toThrow()
    expect(() =>
      DocumentState.fromLayers({ ...meta, width: 0 }, [layer()]),
    ).toThrow()
    expect(() => DocumentState.fromLayers(meta, [layer(), layer()])).toThrow(
      'Duplicate',
    )
    expect(() =>
      DocumentState.fromLayers(meta, [
        { id: 'b', props: props('B'), raster: f.create(4, 4) },
      ]),
    ).toThrow()
  })
})

describe('active layer', () => {
  it('setActive ignores unknown ids', () => {
    const { doc } = make()
    expect(doc.setActive('nope')).toBe(false)
    expect(doc.activeLayer.id).toBe('l2')
    expect(doc.setActive('l0')).toBe(true)
    expect(doc.activeLayer.id).toBe('l0')
  })

  it('removing the active layer selects the layer now at its index', () => {
    const { doc, check } = make()
    doc.setActive('l1')
    const { removed } = doc.removeLayer('l1')
    removed.raster.release()
    expect(doc.activeLayer.id).toBe('l2')
    check()
  })

  it('removing the top active layer selects the one below', () => {
    const { doc, check } = make()
    doc.removeLayer('l2').removed.raster.release()
    expect(doc.activeLayer.id).toBe('l1')
    check()
  })

  it('removing another layer keeps the active layer', () => {
    const { doc } = make()
    doc.setActive('l2')
    doc.removeLayer('l0').removed.raster.release()
    expect(doc.activeLayer.id).toBe('l2')
  })
})

describe('layer structure', () => {
  it('cannot remove the last layer', () => {
    const { doc, check } = make(1)
    expect(() => doc.removeLayer('l0')).toThrow('at least one layer')
    check()
  })

  it('locked layers cannot be removed or replaced, except by a restore', () => {
    const { doc, factory, check } = make(2, [{ locked: true }])
    expect(() => doc.removeLayer('l0')).toThrow('Unlock')
    const r = factory.create(8, 6, 'temp')
    expect(() => doc.replaceRaster('l0', r)).toThrow('Unlock')
    const { old } = doc.replaceRaster('l0', r, { restore: true })
    old.release()
    expect(doc.layers[0].raster).toBe(r)
    check()
  })

  it('replaceRaster rejects a raster of the wrong size or a released one', () => {
    const { doc, factory } = make(1)
    expect(() => doc.replaceRaster('l0', factory.create(2, 2))).toThrow()
    const gone = factory.create(8, 6)
    gone.release()
    expect(() => doc.replaceRaster('l0', gone)).toThrow()
  })

  it('moveLayer keeps ids and order consistent', () => {
    const { doc, check } = make()
    expect(doc.moveLayer('l0', 2)).toEqual({ kind: 'structure' })
    expect(doc.layers.map((l) => l.id)).toEqual(['l1', 'l2', 'l0'])
    expect(doc.moveLayer('l0', 2)).toBeNull()
    expect(doc.moveLayer('l0', 3)).toBeNull()
    expect(doc.moveLayer('l0', -1)).toBeNull()
    check()
  })

  it('insertLayer refuses a 41st layer and duplicate ids', () => {
    const { doc, factory, check } = make(40)
    const extra = factory.create(8, 6)
    expect(() =>
      doc.insertLayer({ id: 'x', props: props('X'), raster: extra }, 40),
    ).toThrow('Maximum 40 layers')
    const small = make(1)
    expect(() =>
      small.doc.insertLayer(
        { id: 'l0', props: props('Again'), raster: small.factory.create(8, 6) },
        1,
      ),
    ).toThrow('Duplicate')
    extra.release()
    check()
  })

  it('insertLayer places the layer at the index', () => {
    const { doc, factory, check } = make(2)
    doc.insertLayer(
      { id: 'n', props: props('New'), raster: factory.create(8, 6) },
      1,
    )
    expect(doc.layers.map((l) => l.id)).toEqual(['l0', 'n', 'l1'])
    check()
  })
})

describe('layer properties', () => {
  it('rejects non-finite opacity, wrong types, unknown blends and ids without change', () => {
    const { doc, check } = make()
    const before = JSON.stringify(doc.info())
    const bad: [string, object][] = [
      ['l0', { opacity: NaN }],
      ['l0', { opacity: Infinity }],
      ['l0', { opacity: '0.5' }],
      ['l0', { visible: 1 }],
      ['l0', { locked: 'yes' }],
      ['l0', { blend: 'darken' }],
      ['l0', { name: 5 }],
      ['l0', { other: true }],
      ['missing', { visible: false }],
    ]
    for (const [id, patch] of bad)
      expect(() => doc.updateLayer(id, patch as Partial<LayerProps>)).toThrow()
    expect(JSON.stringify(doc.info())).toBe(before)
    check()
  })

  it('clamps opacity', () => {
    const { doc } = make()
    doc.updateLayer('l0', { opacity: 1.7 })
    expect(doc.layers[0].opacity).toBe(1)
    doc.updateLayer('l0', { opacity: -2 })
    expect(doc.layers[0].opacity).toBe(0)
  })

  it('returns a change listing what changed, or null when nothing did', () => {
    const { doc } = make()
    expect(doc.updateLayer('l0', { visible: true, opacity: 1 })).toBeNull()
    expect(doc.updateLayer('l0', { visible: false, opacity: 1 })).toEqual({
      kind: 'layer',
      layerId: 'l0',
      keys: ['visible'],
    })
  })

  it('rename trims to 100 characters and defaults to Layer', () => {
    const { doc } = make()
    doc.updateLayer('l0', { name: '  ' + 'x'.repeat(150) + '  ' })
    expect(doc.layers[0].name).toBe('x'.repeat(100))
    doc.updateLayer('l0', { name: '   ' })
    expect(doc.layers[0].name).toBe('Layer')
  })
})

describe('metadata', () => {
  it('trims titles, rejects empty titles, sets and removes cloudId', () => {
    const { doc } = make()
    expect(doc.updateMeta({ title: '  New name ' })).toEqual({
      kind: 'meta',
      keys: ['title'],
    })
    expect(doc.meta.title).toBe('New name')
    expect(() => doc.updateMeta({ title: '   ' })).toThrow()
    expect(() => doc.updateMeta({ title: 4 as unknown as string })).toThrow()
    expect(doc.meta.title).toBe('New name')
    expect(doc.updateMeta({ title: 'New name' })).toBeNull()
    expect(doc.updateMeta({ cloudId: 'c1' })).toEqual({
      kind: 'meta',
      keys: ['cloudId'],
    })
    expect(doc.meta.cloudId).toBe('c1')
    doc.updateMeta({ cloudId: null })
    expect('cloudId' in doc.meta).toBe(false)
  })

  it('meta is a copy that cannot change the document', () => {
    const { doc } = make()
    const m = doc.meta as { title: string }
    m.title = 'Changed'
    expect(doc.meta.title).toBe('Study')
  })
})

describe('pixels and versions', () => {
  it('markPixels with an empty rect returns null', () => {
    const { doc } = make()
    expect(doc.markPixels('l0', { x: 0, y: 0, width: 0, height: 3 })).toBeNull()
    expect(
      doc.markPixels('l0', { x: 20, y: 0, width: 3, height: 3 }),
    ).toBeNull()
  })

  it('markPixels clips to the document', () => {
    const { doc } = make()
    expect(doc.markPixels('l0', { x: -2, y: 4, width: 5, height: 5 })).toEqual({
      kind: 'pixels',
      layerId: 'l0',
      rect: { x: 0, y: 4, width: 3, height: 2 },
    })
  })

  it('layer version and visualVersion follow pixel and visual changes only', () => {
    const { doc } = make()
    const v = () => [
      doc.layers.find((l) => l.id === 'l0')!.version,
      doc.visualVersion,
    ]
    let last = v()
    const changed = (layer: boolean, visual: boolean) => {
      const now = v()
      expect(now[0] !== last[0]).toBe(layer)
      expect(now[1] !== last[1]).toBe(visual)
      last = now
    }
    doc.markPixels('l0', { x: 0, y: 0, width: 1, height: 1 })
    changed(true, true)
    doc.updateLayer('l0', { opacity: 0.5 })
    changed(true, true)
    doc.updateLayer('l0', { locked: true })
    changed(false, false)
    doc.updateLayer('l0', { name: 'Ink' })
    changed(false, false)
    doc.updateMeta({ title: 'Other' })
    changed(false, false)
    doc.setActive('l1')
    changed(false, false)
    doc.moveLayer('l0', 1)
    changed(false, true)
  })

  it('info returns plain objects without rasters', () => {
    const { doc } = make(1)
    expect(doc.info()).toEqual([
      {
        id: 'l0',
        name: 'Layer 1',
        visible: true,
        opacity: 1,
        locked: false,
        blend: 'source-over',
      },
    ])
  })
})

describe('invariants', () => {
  it('reports every breach', () => {
    const { doc, factory } = make(2)
    doc.layers[0].raster.release()
    const layer = doc.layers[1] as unknown as { opacity: number }
    layer.opacity = NaN
    let error: unknown
    try {
      doc.checkInvariants(factory)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(InvariantError)
    expect((error as InvariantError).breaches.length).toBeGreaterThanOrEqual(2)
  })
})
