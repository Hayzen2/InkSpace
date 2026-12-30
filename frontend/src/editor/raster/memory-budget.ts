import type { Size } from '../geometry'

// Estimates count pixel buffers only (4 bytes per pixel). Browsers also use
// memory that cannot be measured here, so the budget lowers the risk of running
// out of memory but cannot rule it out.

const MiB = 1024 * 1024

// A provisional limit, not one measured to be safe in every browser.
export const RASTER_BUDGET_CEILING = 1024 * MiB

export type DocSize = { width: number; height: number; layers: number }
export type CapacityRequest =
  | { kind: 'open' | 'new'; next: DocSize }
  | { kind: 'resize'; current: DocSize; next: DocSize }
  | { kind: 'grow' | 'restore' | 'export'; current: DocSize }
  | BoundsRequest

// All layers of a document get another size at once.
export interface BoundsRequest {
  kind: 'bounds'
  layers: number
  current: Size
  next: Size
  // Bytes of the cut pixels to keep: of this change, and of its undo. Undo and redo leave
  // the second one out, because their way back was already accepted.
  cut: number
  cutBack?: number
  // Bytes of the display of the largest other open document.
  otherDisplay: number
}

export interface CapacityEstimate {
  // Bytes in use now: every unreleased raster of all open documents, plus the
  // display of the largest one.
  live: number
  // Bytes of the document after the operation, display included.
  steady: number
  // Bytes at the operation's worst moment.
  peak: number
  budget: number
  over: boolean
}

export const toMiB = (bytes: number) => Math.max(1, Math.round(bytes / MiB))

export class RasterBudgetError extends Error {
  constructor(readonly estimate: CapacityEstimate) {
    super(
      `This needs about ${toMiB(estimate.peak)} MiB of canvas memory, more than the ${toMiB(estimate.budget)} MiB this browser allows Inkspace. Use fewer or smaller layers.`,
    )
    this.name = 'RasterBudgetError'
  }
}

// `navigator.deviceMemory` is a rough value for installed memory, not free
// memory, so it may only lower the budget.
export function budgetFor(maxBytes: number, deviceMemoryGiB?: number): number {
  if (
    deviceMemoryGiB === undefined ||
    !Number.isFinite(deviceMemoryGiB) ||
    deviceMemoryGiB <= 0
  )
    return maxBytes
  return Math.min(maxBytes, (deviceMemoryGiB * 1024 * MiB) / 4)
}

export const rasterBytes = (width: number, height: number) => width * height * 4
const layerBytes = (size: DocSize) => rasterBytes(size.width, size.height)
// All layers plus the display canvas.
export const steadyBytes = (size: DocSize) =>
  (size.layers + 1) * layerBytes(size)

// Bytes of image texts by group. A text that several places share is one string, so it
// is counted only once, in the first group that has it.
export function countImages(...groups: Iterable<string>[]): number[] {
  const seen = new Set<string>()
  return groups.map((group) => {
    let bytes = 0
    for (const image of group) {
      if (seen.has(image)) continue
      seen.add(image)
      bytes += image.length
    }
    return bytes
  })
}

// The new layers, the cut pixels and the new display exist beside everything old until
// the change is complete. A change is only accepted if its undo fits too, which can need
// more: its new display is the larger one when the canvas shrinks.
function boundsRequirements(request: BoundsRequest) {
  const { layers, cut, cutBack, otherDisplay } = request
  const before = rasterBytes(request.current.width, request.current.height)
  const after = rasterBytes(request.next.width, request.next.height)
  const change = (layers + 1) * after + cut
  if (cutBack === undefined) return { steady: change, added: change }
  const left =
    layers * (after - before) +
    cut +
    Math.max(after, otherDisplay) -
    Math.max(before, otherDisplay)
  const undo = left + (layers + 1) * before + cutBack
  return { steady: change, added: Math.max(change, undo) }
}

// Bytes a request leaves in use, and the most it adds to what is in use now.
function requirements(request: CapacityRequest) {
  switch (request.kind) {
    case 'open':
    case 'new': {
      // One layer-sized buffer to spare: the decoded image, when opening.
      const steady = steadyBytes(request.next)
      return { steady, added: steady + layerBytes(request.next) }
    }
    case 'resize': {
      // Each current layer is also read back once to encode it.
      const steady = steadyBytes(request.next)
      return {
        steady,
        added: layerBytes(request.current) + steady + layerBytes(request.next),
      }
    }
    case 'grow': {
      const added = layerBytes(request.current)
      return { steady: steadyBytes(request.current) + added, added }
    }
    case 'restore':
      // A temporary raster and the decoded image.
      return {
        steady: steadyBytes(request.current),
        added: 2 * layerBytes(request.current),
      }
    case 'export':
      return {
        steady: steadyBytes(request.current),
        added: layerBytes(request.current),
      }
    case 'bounds':
      return boundsRequirements(request)
  }
}

export function estimateCapacity(
  request: CapacityRequest,
  live: number,
  budget: number,
): CapacityEstimate {
  const { steady, added } = requirements(request)
  const peak = live + added
  return { live, steady, peak, budget, over: peak > budget }
}
