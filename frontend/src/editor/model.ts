export const MAX_DIMENSION = 4096
export const MAX_LAYERS = 40

export type LayerInfo = {
  id: string
  name: string
  visible: boolean
  opacity: number
  locked?: boolean
  blend?: 'multiply' | 'screen' | 'overlay' | 'source-over'
}

export type SavedLayer = LayerInfo & { png: string }
export type DrawingDocument = {
  version: 1
  id: string
  cloudId?: string
  title: string
  width: number
  height: number
  dpi?: number
  background?: string
  layers: SavedLayer[]
}

export function blankDocument(): DrawingDocument {
  return {
    version: 1,
    id: crypto.randomUUID(),
    title: 'Untitled illustration',
    width: 1280,
    height: 800,
    layers: [
      {
        id: crypto.randomUUID(),
        name: 'Layer 1',
        visible: true,
        opacity: 1,
        png: '',
      },
    ],
  }
}

export function validateDocument(
  value: unknown,
): asserts value is DrawingDocument {
  if (!value || typeof value !== 'object')
    throw new Error('Invalid project file')
  const doc = value as Partial<DrawingDocument>
  if (doc.dpi !== undefined && (!Number.isFinite(doc.dpi) || doc.dpi <= 0))
    throw new Error('Invalid document resolution')
  if (
    doc.background !== undefined &&
    doc.background !== 'transparent' &&
    (typeof doc.background !== 'string' ||
      !/^#[0-9a-f]{6}$/i.test(doc.background))
  )
    throw new Error('Invalid canvas background')
  if (
    doc.version !== 1 ||
    typeof doc.id !== 'string' ||
    typeof doc.title !== 'string'
  )
    throw new Error('Unsupported project version')
  if (
    typeof doc.width !== 'number' ||
    typeof doc.height !== 'number' ||
    !Number.isInteger(doc.width) ||
    !Number.isInteger(doc.height) ||
    doc.width < 1 ||
    doc.height < 1 ||
    doc.width > MAX_DIMENSION ||
    doc.height > MAX_DIMENSION
  ) {
    throw new Error('Canvas dimensions exceed the supported limit')
  }
  if (
    !Array.isArray(doc.layers) ||
    !doc.layers.length ||
    doc.layers.length > MAX_LAYERS
  )
    throw new Error('Invalid layer count')
  if (new Set(doc.layers.map((l) => l?.id)).size !== doc.layers.length)
    throw new Error('Duplicate layer identifiers')
  for (const layer of doc.layers) {
    if (
      layer?.blend !== undefined &&
      !['source-over', 'multiply', 'screen', 'overlay'].includes(layer.blend)
    )
      throw new Error('Invalid blend mode')
    if (layer?.locked !== undefined && typeof layer.locked !== 'boolean')
      throw new Error('Invalid lock')
    if (
      !layer ||
      typeof layer.id !== 'string' ||
      typeof layer.name !== 'string' ||
      typeof layer.visible !== 'boolean' ||
      typeof layer.opacity !== 'number' ||
      layer.opacity < 0 ||
      layer.opacity > 1 ||
      typeof layer.png !== 'string' ||
      (layer.png && !layer.png.startsWith('data:image/png;base64,'))
    )
      throw new Error('Invalid raster layer data')
  }
}
