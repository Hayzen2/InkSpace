import type { DrawingDocument } from '../editor/document/drawing-document'
import type { OpenResult } from '../editor/engine/drawing-engine'
import type { EngineDocument } from '../editor/engine/engine-document'
import { toMiB, type CapacityEstimate } from '../editor/raster/memory-budget'
import type { Current } from './open-requests'

export const ENGINE_MISSING_MESSAGE =
  'This browser could not start the drawing canvas.'

export function overBudgetQuestion(estimate: CapacityEstimate) {
  return `This project needs about ${toMiB(estimate.peak)} MiB of canvas memory, more than the ${toMiB(estimate.budget)} MiB limit. Opening it may make this tab slow or close it. Your saved copy is not changed. Open anyway?`
}

export interface OpenEngine {
  readonly disposed: boolean
  whenIdle(): Promise<void>
  documents(): EngineDocument[]
  close(document: EngineDocument): void
  estimateOpen(data: DrawingDocument): CapacityEstimate
  open(
    data: DrawingDocument,
    options: {
      growth?: boolean
      allowOverBudget?: boolean
      onCommitted?: (document: EngineDocument) => void
    },
  ): Promise<OpenResult>
}

export interface OpenSteps {
  engine: OpenEngine | undefined
  // Saves the document being left. False when the user stays in it.
  saveCurrent(): Promise<unknown>
  confirm(message: string): boolean
  // Updates the editor for the opened document.
  commit(): void | Promise<void>
}

export type OpenOutcome = 'opened' | 'stale' | 'cancelled'

// Checks after every await that the request is still current. `growth` is for new
// and resized canvases, whose memory was checked before they were built.
export async function openInEditor(
  steps: OpenSteps,
  data: DrawingDocument,
  current: Current,
  options: { growth?: boolean } = {},
): Promise<OpenOutcome> {
  const engine = steps.engine
  if (!engine) throw new Error(ENGINE_MISSING_MESSAGE)
  await engine.whenIdle()
  if (!current()) return 'stale'
  const leaving = await steps.saveCurrent()
  if (!current()) return 'stale'
  if (leaving === false) return 'cancelled'
  let allowOverBudget = false
  if (!options.growth) {
    const estimate = engine.estimateOpen(data)
    if (estimate.over) {
      if (!steps.confirm(overBudgetQuestion(estimate))) return 'cancelled'
      allowOverBudget = true
    }
  }
  // Once the engine has swapped documents, the editor must show the new one, even
  // if a newer request has started since.
  let swapped = false
  const problems: unknown[] = []
  try {
    await engine.open(data, {
      growth: options.growth,
      allowOverBudget,
      onCommitted(document) {
        swapped = true
        for (const other of engine.documents())
          if (other !== document) engine.close(other)
        current.committed()
      },
    })
  } catch (error) {
    if (!swapped) throw error
    problems.push(error)
  }
  if (!swapped || engine.disposed) return 'stale'
  await steps.commit()
  if (problems.length) throw problems[0]
  return 'opened'
}
