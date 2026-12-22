// A frozen copy of the project validator as it was before the engine
// refactor. Tests run documents through this copy and the current
// validator to prove that the current code accepts and rejects exactly the
// same project files. Do not edit it to match later changes. The limits are
// copied as they were, so a change to the current limits is caught too.
import type { DrawingDocument } from '../document/drawing-document'

const MAX_DIMENSION = 4096
const MAX_LAYERS = 40

export function validateBaselineDocument(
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
