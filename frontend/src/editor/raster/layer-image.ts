import type { RasterSurface } from './raster-factory'

export type DecodedImage = CanvasImageSource & { width: number; height: number }
export type ImageDecoder = (url: string) => Promise<DecodedImage>

export const UNDECODABLE_LAYER = 'Could not decode a raster layer'

// Encoding a layer is slow, so its PNG is kept until the pixels change. An
// empty string stands for an empty layer.
const encodedLayers = new WeakMap<HTMLCanvasElement, string>()

export function encodeLayer({ canvas }: RasterSurface) {
  const known = encodedLayers.get(canvas)
  if (known !== undefined) return known
  const png = canvas.toDataURL('image/png')
  encodedLayers.set(canvas, png)
  return png
}

// The kept PNG, if there is one. Never encodes.
export const knownEncoding = ({ canvas }: RasterSurface) =>
  encodedLayers.get(canvas)

export function markLayerEncoded({ canvas }: RasterSurface, png: string) {
  encodedLayers.set(canvas, png)
}

// Must be called before a layer's pixels change.
export function markLayerChanged({ canvas }: RasterSurface) {
  encodedLayers.delete(canvas)
}

export function decodeImage(url: string): Promise<DecodedImage> {
  const image = new Image()
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(UNDECODABLE_LAYER))
    image.src = url
  })
}

// After a canvas resize, the image can be smaller or larger than the raster. It
// is then drawn at the top left.
export function drawLayerImage(
  raster: RasterSurface,
  image: DecodedImage | null,
  png: string,
) {
  const { ctx } = raster
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, raster.width, raster.height)
  if (image) ctx.drawImage(image, 0, 0)
  ctx.restore()
  // The PNG only matches the raster when their sizes are equal.
  if (!image) markLayerEncoded(raster, '')
  else if (image.width === raster.width && image.height === raster.height)
    markLayerEncoded(raster, png)
  else markLayerChanged(raster)
}
