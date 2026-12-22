import type { Layer } from '../document/document-state'
import type { Rect } from '../geometry'

export type Scale = { x: number; y: number }

// Draws `layers` over `background` inside `rect` (document pixels) and returns
// how many layers were drawn. A scale places the result in the scaled rectangle
// of the target. The caller's context state is left unchanged.
export function compositeRegion(
  ctx: CanvasRenderingContext2D,
  layers: readonly Layer[],
  background: string,
  rect: Rect,
  scale: Scale = { x: 1, y: 1 },
): number {
  const scaled = scale.x !== 1 || scale.y !== 1
  const dx = Math.round(rect.x * scale.x)
  const dy = Math.round(rect.y * scale.y)
  const dw = Math.round((rect.x + rect.width) * scale.x) - dx
  const dh = Math.round((rect.y + rect.height) * scale.y) - dy
  let drawn = 0
  ctx.save()
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    // One-to-one copies must not be resampled.
    ctx.imageSmoothingEnabled = scaled
    ctx.clearRect(dx, dy, dw, dh)
    if (background !== 'transparent') {
      ctx.fillStyle = background
      ctx.fillRect(dx, dy, dw, dh)
    }
    for (const layer of layers) {
      if (!layer.visible || layer.opacity <= 0) continue
      ctx.globalAlpha = layer.opacity
      ctx.globalCompositeOperation = layer.blend
      ctx.drawImage(
        layer.raster.canvas,
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        dx,
        dy,
        dw,
        dh,
      )
      drawn++
    }
  } finally {
    ctx.restore()
  }
  return drawn
}
