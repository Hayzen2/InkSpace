export const MAX_DIMENSION = 4096
export const MAX_LAYERS = 40

export type LayerInfo = {
  id: string
  name: string
  visible: boolean
  opacity: number
}

export type SavedLayer = LayerInfo & { png: string }
export type DrawingDocument = {
  version: 1
  id: string
  cloudId?: string
  title: string
  width: number
  height: number
  layers: SavedLayer[]
}

export function blankDocument(): DrawingDocument {
  return {
    version: 1,
    id: crypto.randomUUID(),
    title: 'Untitled illustration',
    width: 1280,
    height: 800,
    layers: [{ id: crypto.randomUUID(), name: 'Layer 1', visible: true, opacity: 1, png: '' }],
  }
}

export function validateDocument(value: unknown): asserts value is DrawingDocument {
  if (!value || typeof value !== 'object') throw new Error('Invalid project file')
  const doc = value as Partial<DrawingDocument>
  if (doc.version !== 1 || typeof doc.id !== 'string' || typeof doc.title !== 'string') throw new Error('Unsupported project version')
  if (typeof doc.width !== 'number' || typeof doc.height !== 'number' || !Number.isInteger(doc.width) || !Number.isInteger(doc.height) || doc.width < 1 || doc.height < 1 || doc.width > MAX_DIMENSION || doc.height > MAX_DIMENSION) {
    throw new Error('Canvas dimensions exceed the supported limit')
  }
  if (!Array.isArray(doc.layers) || !doc.layers.length || doc.layers.length > MAX_LAYERS) throw new Error('Invalid layer count')
  for (const layer of doc.layers) {
    if (!layer || typeof layer.id !== 'string' || typeof layer.name !== 'string' || typeof layer.visible !== 'boolean' ||
        typeof layer.opacity !== 'number' || layer.opacity < 0 || layer.opacity > 1 || typeof layer.png !== 'string' ||
        (layer.png && !layer.png.startsWith('data:image/png;base64,'))) throw new Error('Invalid raster layer data')
  }
}
