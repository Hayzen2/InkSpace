import type { DocumentState } from '../document/document-state'
import { previewSize } from '../geometry'
import type { RasterFactory } from '../raster/raster-factory'
import { compositeRegion } from './compositor'
import { PreviewCache } from './preview-cache'

// Small images of one document and its layers. Each document has its own, because
// copies share the ids of their layers.
export class DocumentPreviews {
  private readonly cache = new PreviewCache()

  constructor(
    private readonly doc: DocumentState,
    private readonly rasters: RasterFactory,
    private readonly made: () => void = () => {},
  ) {}

  get size() {
    return this.cache.size
  }

  // A data URL of one layer, or of the document without a layer id. With
  // `keepCached`, an outdated cached image is returned instead of a new one.
  image(
    layerId: string | undefined,
    width: number,
    keepCached = false,
  ): string {
    const { doc, cache } = this
    const layer = layerId ? doc.layers.find((l) => l.id === layerId) : undefined
    if (layerId && !layer) throw new Error('Unknown layer')
    cache.keepOnly(new Set(doc.layers.map((l) => l.id)))
    const version = layer ? layer.version : doc.visualVersion
    const cached = cache.get(layerId ?? '', width)
    if (cached && (cached.version === version || keepCached)) return cached.url
    const { width: dw, height: dh, background } = doc.meta
    const size = previewSize(doc.meta, width)
    const target = this.rasters.create(size.width, size.height, 'temp')
    try {
      const scale = { x: size.width / dw, y: size.height / dh }
      const whole = { x: 0, y: 0, width: dw, height: dh }
      if (layer)
        compositeRegion(target.ctx, [layer], 'transparent', whole, scale)
      else compositeRegion(target.ctx, doc.layers, background, whole, scale)
      const png = !!layer || background === 'transparent'
      const url = png
        ? target.canvas.toDataURL('image/png')
        : target.canvas.toDataURL('image/jpeg', 0.82)
      this.made()
      cache.set(layerId ?? '', width, { version, url })
      return url
    } finally {
      target.release()
    }
  }

  evict(layerId: string) {
    this.cache.evict(layerId)
  }

  clear() {
    this.cache.clear()
  }
}
