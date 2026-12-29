import {
  RasterBudgetError,
  toMiB,
  type CapacityEstimate,
} from '../../editor/raster/memory-budget'
import { quotedTitle } from '../../shared/shown-title'

// Something does not fit beside the open documents. Closing some of them helps, and
// only the user decides which.
export class MemoryRefusal extends Error {
  readonly closingHelps = true
}

export function refusalText(
  { live, peak, budget }: CapacityEstimate,
  open: number,
  title?: string,
) {
  const free = Math.max(0, budget - live)
  return `${title === undefined ? 'This' : quotedTitle(title)} needs about ${toMiB(peak - live)} MiB of canvas memory, and ${free ? toMiB(free) : 0} MiB are free. ${
    open === 1
      ? '1 document is open. Close it and try again.'
      : `${open} documents are open. Close one or more and try again.`
  }`
}

// Whether there is room once only `kept` bytes are in use.
export const wouldFit = (
  { live, peak, budget }: CapacityEstimate,
  kept: number,
) => peak - live + kept <= budget

interface OpenDocuments {
  open: number
  // How many of them could be closed for this.
  closable: number
  // Bytes of the documents that could not. Left out when a stored project is opened:
  // one that is too large for the budget can still be opened alone.
  kept?: number
}

// Explains a refusal for lack of memory, if closing documents would help.
export function explainRefusal(
  error: unknown,
  { open, closable, kept }: OpenDocuments,
  title?: string,
) {
  if (!(error instanceof RasterBudgetError) || !closable) return error
  const { estimate } = error
  if (kept !== undefined && !wouldFit(estimate, kept)) return error
  return new MemoryRefusal(refusalText(estimate, open, title))
}

export const closingHelps = (error: unknown) => error instanceof MemoryRefusal
