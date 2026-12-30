import type {
  Background,
  DocumentMeta,
  DocumentState,
  NewLayer,
} from '../document/document-state'
import {
  denormalizeLayer,
  type DrawingDocument,
  type NormalizedLayer,
} from '../document/drawing-document'
import type { RasterSurface } from '../raster/raster-factory'

export function toMeta(data: DrawingDocument): DocumentMeta {
  return {
    id: data.id,
    ...(data.cloudId !== undefined ? { cloudId: data.cloudId } : {}),
    title: data.title,
    width: data.width,
    height: data.height,
    dpi: data.dpi ?? 96,
    background: (data.background ?? '#ffffff') as Background,
  }
}

export function toNewLayer(
  layer: NormalizedLayer,
  raster: RasterSurface,
): NewLayer {
  const { name, visible, opacity, locked, blend } = layer
  return {
    id: layer.id,
    props: { name, visible, opacity, locked, blend },
    raster,
    // A layer without a picture is empty. Any other is not searched for its real edges.
    ...(layer.png ? {} : { painted: null }),
  }
}

export function toDrawingDocument(
  doc: DocumentState,
  encode: (raster: RasterSurface) => string,
): DrawingDocument {
  const { meta } = doc
  return {
    version: 1,
    id: meta.id,
    ...(meta.cloudId !== undefined ? { cloudId: meta.cloudId } : {}),
    title: meta.title,
    width: meta.width,
    height: meta.height,
    background: meta.background,
    dpi: meta.dpi,
    layers: doc.layers.map((layer) =>
      denormalizeLayer({
        id: layer.id,
        name: layer.name,
        visible: layer.visible,
        opacity: layer.opacity,
        locked: layer.locked,
        blend: layer.blend,
        png: encode(layer.raster),
      }),
    ),
  }
}
