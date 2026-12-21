// Latest-request-wins for everything that opens a document in the editor:
// library open, import, tab switch, new canvas, resize and recovery. A new
// request supersedes any earlier one, even one still running; the earlier
// one then stops at its next check without touching the editor's state.
import type { OpenResult } from '../editor/engine'
import type { DrawingDocument } from '../editor/model'
import type { CapacityEstimate } from '../editor/raster'

export const ENGINE_MISSING_MESSAGE =
  'This browser could not start the drawing canvas.'

const mib = (bytes: number) => Math.max(1, Math.round(bytes / (1024 * 1024)))

export function overBudgetQuestion(estimate: CapacityEstimate) {
  return `This project needs about ${mib(estimate.peak)} MiB of canvas memory, more than the ${mib(estimate.budget)} MiB limit. Opening it may make this tab slow or close it. Your saved copy is not changed. Open anyway?`
}

// True while the request that received it is still the latest one and the
// engine has not been closed.
export type Current = () => boolean

export interface OpenRequestHooks {
  engine(): { cancelPendingOpen(): void; disposed: boolean } | undefined
  // Whether another action is running. Open requests may supersede each
  // other, but they do not interrupt other kinds of action.
  busy(): boolean
  setBusy(on: boolean): void
  report(error: unknown): void
}

export function createOpenRequests(hooks: OpenRequestHooks) {
  let latest = 0
  let running = 0
  return {
    async run(action: (current: Current) => Promise<unknown>): Promise<void> {
      if (hooks.busy() && !running) return
      const token = ++latest
      running = token
      // Stops an older request's engine open before this request awaits
      // anything, so it cannot complete later, even if this request is
      // cancelled or fails.
      hooks.engine()?.cancelPendingOpen()
      hooks.setBusy(true)
      const current = () => token === latest && !hooks.engine()?.disposed
      try {
        await action(current)
      } catch (error) {
        // A superseded request's failure is no longer anyone's concern.
        if (current()) hooks.report(error)
      } finally {
        if (token === latest) {
          running = 0
          hooks.setBusy(false)
        }
      }
    },
  }
}

export interface OpenEngine {
  whenIdle(): Promise<void>
  estimateOpen(data: DrawingDocument): CapacityEstimate
  open(
    data: DrawingDocument,
    options: { growth?: boolean; allowOverBudget?: boolean },
  ): Promise<OpenResult>
}

export interface OpenSteps {
  engine: OpenEngine | undefined
  // The pre-switch save of the document being left: the only storage write
  // an open request may cause.
  saveCurrent(): Promise<unknown>
  confirm(message: string): boolean
  // Updates the editor for the opened document.
  commit(): void | Promise<void>
}

export type OpenOutcome = 'opened' | 'stale' | 'cancelled'

// Opens a document for one request, checking after every await that the
// request is still current. `growth` is for new canvas and resize, whose
// memory check happens before the document is built.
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
  await steps.saveCurrent()
  if (!current()) return 'stale'
  let allowOverBudget = false
  if (!options.growth) {
    const estimate = engine.estimateOpen(data)
    if (estimate.over) {
      // Asked on every such open; there is no remembered answer.
      if (!steps.confirm(overBudgetQuestion(estimate))) return 'cancelled'
      allowOverBudget = true
    }
  }
  const result = await engine.open(data, {
    growth: options.growth,
    allowOverBudget,
  })
  if (result !== 'opened' || !current()) return 'stale'
  await steps.commit()
  return 'opened'
}
