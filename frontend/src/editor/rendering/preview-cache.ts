// Panels ask for two widths: layer thumbnails and the navigator.
const WIDTHS_PER_LAYER = 2

type Preview = { version: number; url: string }

const layerOf = (key: string) => key.slice(0, key.lastIndexOf('|'))

// Preview images by layer and width. The empty layer id is the whole document.
export class PreviewCache {
  private readonly entries = new Map<string, Preview>()

  get size() {
    return this.entries.size
  }

  get(layerId: string, width: number) {
    return this.entries.get(`${layerId}|${width}`)
  }

  set(layerId: string, width: number, preview: Preview) {
    const key = `${layerId}|${width}`
    this.entries.delete(key)
    this.entries.set(key, preview)
    // A Map keeps insertion order, so the first keys are the oldest.
    const keys = [...this.entries.keys()].filter((k) => layerOf(k) === layerId)
    const excess = Math.max(0, keys.length - WIDTHS_PER_LAYER)
    for (const old of keys.slice(0, excess)) this.entries.delete(old)
  }

  evict(layerId: string) {
    for (const key of [...this.entries.keys()])
      if (layerOf(key) === layerId) this.entries.delete(key)
  }

  // Drops layers that are no longer in the document.
  keepOnly(layerIds: ReadonlySet<string>) {
    for (const key of [...this.entries.keys()]) {
      const id = layerOf(key)
      if (id && !layerIds.has(id)) this.entries.delete(key)
    }
  }

  clear() {
    this.entries.clear()
  }
}
