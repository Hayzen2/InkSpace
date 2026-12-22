import type { BrushSample, BrushSettings } from './brush-settings'

// Paints dabs along a segment. A segment without length is one dab.
export function paintCanvasSegment(
  ctx: CanvasRenderingContext2D,
  from: BrushSample,
  to: BrushSample,
  brush: BrushSettings,
) {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  if (length === 0) return paintDab(ctx, to, brush)
  const spacing = Math.max(1, (brush.size * brush.spacing) / 100)
  const steps = Math.max(1, Math.ceil(length / spacing))
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const dab = {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
      pressure: from.pressure + (to.pressure - from.pressure) * t,
    }
    paintDab(ctx, dab, brush)
  }
}

function paintDab(
  ctx: CanvasRenderingContext2D,
  { x, y, pressure }: BrushSample,
  brush: BrushSettings,
) {
  const size = Math.max(
    1,
    brush.size * (0.18 + 0.82 * Math.pow(pressure, 0.75)),
  )
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = brush.eraser
    ? 'destination-out'
    : 'source-over'
  ctx.globalAlpha = brush.opacity / 100
  ctx.fillStyle = brush.eraser ? '#000000' : brush.color
  if (brush.hardness < 100) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, size / 2)
    gradient.addColorStop(brush.hardness / 100, brush.color)
    gradient.addColorStop(1, brush.color + '00')
    ctx.fillStyle = gradient
  }
  ctx.beginPath()
  ctx.arc(x, y, size / 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}
