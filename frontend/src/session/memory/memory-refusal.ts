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
  estimate: CapacityEstimate,
  open: number,
  title?: string,
) {
  return `${needed(title === undefined ? 'This' : quotedTitle(title), estimate)} ${closeSome(open)}`
}

const closeSome = (open: number) =>
  open === 1
    ? '1 document is open. Close it and try again.'
    : `${open} documents are open. Close one or more and try again.`

function needed(what: string, { live, peak, budget }: CapacityEstimate) {
  const free = Math.max(0, budget - live)
  return `${what} needs about ${toMiB(peak - live)} MiB of canvas memory, and ${free ? toMiB(free) : 0} MiB are free.`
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

// Explains why undo or redo has no room. Its step waits, because nothing is thrown away to
// make some. Removing layers is no advice, because it would end the steps.
export function explainStepRefusal(
  error: unknown,
  step: string,
  { open, closable, kept }: Required<OpenDocuments>,
) {
  if (!(error instanceof RasterBudgetError)) return error
  const { estimate } = error
  const facts = `${needed(step, estimate)} Nothing was changed.`
  if (closable && wouldFit(estimate, kept))
    return new MemoryRefusal(`${facts} ${closeSome(open)}`)
  return new Error(
    `${facts} ${
      closable
        ? 'Closing other documents would not be enough.'
        : 'No other document is open that could be closed.'
    } Drawing, saving and exporting still work.`,
  )
}

export const closingHelps = (error: unknown) => error instanceof MemoryRefusal
