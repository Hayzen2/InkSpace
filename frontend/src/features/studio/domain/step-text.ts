import type { StepInfo } from '../../../editor/engine/drawing-engine'

// How the history panel names an undo step.
export function stepText(step: StepInfo): string {
  if (step.kind === 'stroke') return `Stroke on ${step.layer}`
  if (step.kind !== 'properties') {
    const name = step.kind === 'crop' ? 'Crop' : 'Resize'
    return `${name} to ${step.to.width} × ${step.to.height}`
  }
  const { dpi, background } = step
  if (dpi === undefined) return 'Background changed'
  return background === undefined
    ? `DPI to ${dpi}`
    : 'DPI and background changed'
}
