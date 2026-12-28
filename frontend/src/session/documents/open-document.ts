import type { DrawingDocument } from '../../editor/document/drawing-document'
import type { OpenResult } from '../../editor/engine/drawing-engine'
import type { EngineDocument } from '../../editor/engine/engine-document'
import {
  RasterBudgetError,
  toMiB,
  type CapacityEstimate,
} from '../../editor/raster/memory-budget'
import type { Current } from './open-requests'

export const ENGINE_MISSING_MESSAGE =
  'This browser could not start the drawing canvas.'

export function overBudgetQuestion(
  estimate: CapacityEstimate,
  options: { replaces?: boolean } = {},
) {
  return [
    `This project needs about ${toMiB(estimate.peak)} MiB of canvas memory, more than the ${toMiB(estimate.budget)} MiB limit.`,
    'Opening it may make this tab slow or close it.',
    options.replaces
      ? 'If it cannot be opened, the document here stays.'
      : 'Your saved copy is not changed.',
    'Open anyway?',
  ].join(' ')
}

export interface OpenEngine {
  readonly disposed: boolean
  whenIdle(): Promise<void>
  estimateOpen(data: DrawingDocument): CapacityEstimate
  open(
    data: DrawingDocument,
    options: {
      growth?: boolean
      allowOverBudget?: boolean
      mayShow?: () => void
      onCommitted?: (document: EngineDocument) => void
    },
  ): Promise<OpenResult>
}

export interface OpenSteps {
  engine: OpenEngine | undefined
  // Whether other documents stay open. Then nothing may exceed the memory budget,
  // because every further one would add to the excess.
  hasOthers(): boolean
  confirm(message: string): boolean
  // Throws when the new document may not be shown any more.
  mayShow?(): void
  // Adds the shown document to the workspace, in the same step. Must not throw.
  commit(document: EngineDocument): void
}

export type OpenOutcome = 'opened' | 'stale' | 'cancelled'

// Checks after every await that the request is still current. `growth` is for new
// and resized canvases, whose memory was checked before they were built.
export async function openInEditor(
  steps: OpenSteps,
  data: DrawingDocument,
  current: Current,
  options: { growth?: boolean; replaces?: boolean } = {},
): Promise<OpenOutcome> {
  const engine = steps.engine
  if (!engine) throw new Error(ENGINE_MISSING_MESSAGE)
  await engine.whenIdle()
  if (!current()) return 'stale'
  let allowOverBudget = false
  if (!options.growth) {
    const estimate = engine.estimateOpen(data)
    if (estimate.over) {
      if (steps.hasOthers()) throw new RasterBudgetError(estimate)
      if (!steps.confirm(overBudgetQuestion(estimate, options)))
        return 'cancelled'
      allowOverBudget = true
    }
  }
  // Once the engine shows the new document, the workspace must have it, even if a
  // newer request has started since.
  let committed = false
  await engine.open(data, {
    growth: options.growth,
    allowOverBudget,
    mayShow: steps.mayShow,
    onCommitted(document) {
      committed = true
      current.committed()
      steps.commit(document)
    },
  })
  return committed && !engine.disposed ? 'opened' : 'stale'
}
