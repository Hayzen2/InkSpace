export interface BrushSettings {
  color: string
  // Diameter in document pixels at full pressure.
  size: number
  // Percent.
  opacity: number
  stabilize: number
  eraser: boolean
  // Exponent applied to pen pressure.
  curve: number
  pressure: boolean
  // Distance between dabs, in percent of the size.
  spacing: number
  // Percent; below 100 the edge is soft.
  hardness: number
}

export interface BrushSample {
  x: number
  y: number
  pressure: number
}

// The Rust brush has a fixed edge and spacing, so other settings use Canvas 2D.
export const suitsRustBrush = (brush: BrushSettings) =>
  brush.hardness === 100 && brush.spacing === 18

export function samplePressure(event: PointerEvent, settings: BrushSettings) {
  if (!settings.pressure) return 1
  if (event.pointerType !== 'pen') return 0.75
  return Math.max(0.08, event.pressure ** (settings.curve ?? 1))
}
