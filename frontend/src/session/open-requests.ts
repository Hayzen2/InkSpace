// Latest-request-wins for everything that opens a document in the editor:
// library open, import, tab switch, new canvas, resize and recovery. A new
// request supersedes any earlier one, even one still running; the earlier
// one then stops at its next check without touching the editor's state.
import type { OpenResult } from '../editor/engine/drawing-engine'
import type { DrawingDocument } from '../editor/document/drawing-document'
import type { CapacityEstimate } from '../editor/raster/raster-factory'

export const ENGINE_MISSING_MESSAGE =
  'This browser could not start the drawing canvas.'

const mib = (bytes: number) => Math.max(1, Math.round(bytes / (1024 * 1024)))

export function overBudgetQuestion(estimate: CapacityEstimate) {
  return `This project needs about ${mib(estimate.peak)} MiB of canvas memory, more than the ${mib(estimate.budget)} MiB limit. Opening it may make this tab slow or close it. Your saved copy is not changed. Open anyway?`
}

// Given to each request's action. Calling it tells whether the request is
// still the latest one and the engine has not been closed.
export interface Current {
  (): boolean
  // Records that the engine now shows this request's document. The request
  // can no longer be cancelled and must finish its remaining steps.
  committed(): void
}

export type RequestOutcome =
  | { kind: 'opened' }
  // Stopped by its owner, replaced by a newer request, or declined.
  | { kind: 'cancelled' }
  // Not started, because another kind of action is running.
  | { kind: 'busy' }
  | { kind: 'failed'; error: unknown }

export interface OpenRequest {
  // Never rejects.
  readonly done: Promise<RequestOutcome>
  // Stops this request and no other. Returns false when there is nothing
  // left to stop: it has finished, was replaced, or has already opened.
  cancel(): boolean
}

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
  // The interface steps of a request whose document is already open.
  let finishing: Promise<unknown> | null = null

  function start(action: (current: Current) => Promise<unknown>): OpenRequest {
    if (hooks.busy() && !running)
      return { done: Promise.resolve({ kind: 'busy' }), cancel: () => false }
    const token = ++latest
    running = token
    let committed = false
    let finished = () => {}
    // Stops an older request's engine open before this request awaits
    // anything, so it cannot complete later, even if this request is
    // cancelled or fails.
    hooks.engine()?.cancelPendingOpen()
    hooks.setBusy(true)
    const alive = () => !hooks.engine()?.disposed
    const current = Object.assign(() => token === latest && alive(), {
      committed() {
        committed = true
        finishing = new Promise<void>((resolve) => (finished = resolve))
      },
    })
    async function perform(): Promise<RequestOutcome> {
      try {
        // Lets the interface catch up with the document that has just been
        // opened, so this request starts from a consistent state.
        if (finishing) await finishing
        if (current()) await action(current)
        return { kind: committed ? 'opened' : 'cancelled' }
      } catch (error) {
        if (committed) {
          // The document is open; only a later step failed.
          if (alive()) hooks.report(error)
          return { kind: 'opened' }
        }
        // A superseded request's failure is no longer anyone's concern.
        return current() ? { kind: 'failed', error } : { kind: 'cancelled' }
      } finally {
        if (committed) {
          finishing = null
          finished()
        }
        if (token === latest) {
          running = 0
          hooks.setBusy(false)
        }
      }
    }
    return {
      done: perform(),
      cancel() {
        if (token !== latest || running !== token || committed) return false
        latest++
        running = 0
        hooks.engine()?.cancelPendingOpen()
        hooks.setBusy(false)
        return true
      },
    }
  }

  return {
    start,
    // For callers without a place of their own to show a failure.
    async run(action: (current: Current) => Promise<unknown>): Promise<void> {
      const outcome = await start(action).done
      if (outcome.kind === 'failed') hooks.report(outcome.error)
    },
  }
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
      onCommitted?: () => void
    },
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
  // Whether the engine has swapped documents decides everything below, not
  // whether a newer request has started since: the editor must always show
  // the document the engine has.
  let swapped = false
  const problems: unknown[] = []
  try {
    await engine.open(data, {
      growth: options.growth,
      allowOverBudget,
      onCommitted() {
        swapped = true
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
