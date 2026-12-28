import { describe, expect, it, vi } from 'vitest'
import {
  brush,
  openNow,
  pen,
  project,
  setup,
  W,
  H,
  type EngineSetup,
  stateOf,
} from '../../../editor/test-support/engine-test-kit'
import { RasterBudgetError } from '../../../editor/raster/memory-budget'
import { flushPromises } from '../../../editor/test-support/scheduling'
import {
  ENGINE_MISSING_MESSAGE,
  openInEditor,
  overBudgetQuestion,
} from '../open-document'
import { createOpenRequests, type Current } from '../open-requests'
import type { EngineDocument } from '../../../editor/engine/engine-document'
import type { DrawingDocument } from '../../../editor/document/drawing-document'

// Opens documents the way the app does and records what each step did.
// Like the workspace, `commit` decides which documents stay open: here only the new one,
// unless `beside` is set.
function editor(
  t: EngineSetup | undefined,
  confirmAnswer = true,
  beside = false,
  mayShow = () => {},
) {
  let busy = false
  const reported: unknown[] = []
  const commits: string[] = []
  const questions: string[] = []
  const requests = createOpenRequests({
    engine: () => t?.engine,
    busy: () => busy,
    setBusy: (on) => (busy = on),
    report: (e) => reported.push(e),
  })
  const open = (data: DrawingDocument, outcome: string[] = []) =>
    requests.run(async (current: Current) => {
      outcome.push(
        await openInEditor(
          {
            engine: t?.engine,
            hasOthers: () => beside,
            confirm: (q) => (questions.push(q), confirmAnswer),
            mayShow,
            commit(document) {
              commits.push(document.meta().id)
              if (!beside) closeOthers(t!, document)
            },
          },
          data,
          current,
        ),
      )
    })
  return {
    open,
    requests,
    reported,
    commits,
    questions,
    isBusy: () => busy,
    setBusy: (on: boolean) => (busy = on),
  }
}

function closeOthers(t: EngineSetup, document: EngineDocument) {
  for (const other of t.engine.documents())
    if (other !== document) t.engine.close(other)
}

describe('open requests', () => {
  it('a superseded open request never commits its engine open', async () => {
    const t = setup()
    await openNow(t, project('start', ['']))
    const e = editor(t)
    const firstOutcome: string[] = []
    const first = e.open(project('a', ['#ff0000']), firstOutcome)
    await flushPromises()
    expect(stateOf(t.engine)).toBe('opening')
    const second = e.open(project('b', ['#00ff00']))
    // The older decode finishes first; its open must not commit.
    t.decoder.resolve(0)
    await first
    expect(firstOutcome).toEqual(['stale'])
    await t.decoder.drain()
    await second
    expect(e.commits).toEqual(['b'])
    expect(t.engine.activeDocument?.meta()?.id).toBe('b')
    expect(e.isBusy()).toBe(false)
  })

  it('a superseded request stays superseded when the newer request is cancelled at its confirmation', async () => {
    // Room for the one-layer project's open peak, not the four-layer one's.
    const t = setup({ budget: 6 * W * H * 4 })
    await openNow(t, project('start', ['']))
    const e = editor(t, false)
    const first = e.open(project('a', ['#ff0000']))
    await flushPromises()
    const newerOutcome: string[] = []
    await e.open(project('big', ['', '', '', '']), newerOutcome)
    expect(newerOutcome).toEqual(['cancelled'])
    expect(e.questions).toHaveLength(1)
    t.decoder.resolve(0)
    await first
    await flushPromises()
    expect(e.commits).toEqual([])
    expect(t.engine.activeDocument?.meta()?.id).toBe('start')
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.rasters.live).toBe(1)
    expect(e.isBusy()).toBe(false)
  })

  it('a superseded request stays superseded when the newer request fails', async () => {
    const t = setup()
    await openNow(t, project('start', ['']))
    const e = editor(t)
    const first = e.open(project('a', ['#ff0000']))
    await flushPromises()
    const second = e.open(project('b', ['#00ff00']))
    await flushPromises()
    t.decoder.reject(1)
    await second
    expect(e.reported).toHaveLength(1)
    t.decoder.resolve(0)
    await first
    expect(e.commits).toEqual([])
    expect(t.engine.activeDocument?.meta()?.id).toBe('start')
    expect(t.rasters.live).toBe(1)
  })

  it('a request superseded while it waits for an undo stops before opening', async () => {
    const t = setup()
    await openNow(t, project('start', ['']))
    t.engine.begin(pen(2, 2), brush)
    t.engine.end()
    const e = editor(t)
    const undo = t.engine.undo()
    const outcomes: string[] = []
    const first = e.open(project('a', ['#ff0000']), outcomes)
    await flushPromises()
    const second = e.open(project('b', ['']), outcomes)
    await t.decoder.drain()
    await Promise.all([undo, first, second])
    expect(outcomes.sort()).toEqual(['opened', 'stale'])
    expect(e.commits).toEqual(['b'])
    // The older request never asked the engine to decode its document.
    expect(t.decoder.pending).toBe(0)
  })

  it('reports the failure of the latest request only', async () => {
    const t = setup()
    await openNow(t, project('start', ['']))
    const e = editor(t)
    const failing = e.open(project('a', ['#ff0000']))
    await flushPromises()
    const newer = e.open(project('b', ['']))
    t.decoder.reject(0)
    await failing
    await newer
    expect(e.reported).toEqual([])
    expect(e.commits).toEqual(['b'])
  })

  it('does not start while another kind of action is running', async () => {
    const t = setup()
    const e = editor(t)
    e.setBusy(true)
    const action = vi.fn(async () => {})
    await e.requests.run(action)
    expect(action).not.toHaveBeenCalled()
  })

  it('asks every time an existing project is over budget, and opens it when accepted', async () => {
    const t = setup({ budget: 3 * W * H * 4 })
    await openNow(t, project('start', ['']))
    const e = editor(t, true)
    const big = project('big', ['', '', '', ''])
    await e.open(big)
    await e.open(project('big2', ['', '', '', '']))
    expect(e.questions).toHaveLength(2)
    expect(e.questions[0]).toBe(overBudgetQuestion(t.engine.estimateOpen(big)))
    expect(e.questions[0]).toMatch(
      /^This project needs about \d+ MiB of canvas memory, more than the \d+ MiB limit\./,
    )
    expect(e.commits).toEqual(['big', 'big2'])
  })

  it('refuses what is over the budget beside another document, without a question', async () => {
    const t = setup({ budget: 5 * W * H * 4 })
    await openNow(t, project('start', ['']))
    const before = t.rasters.live
    const e = editor(t, true, true)
    await e.open(project('big', ['', '', '', '']))
    expect(e.questions).toEqual([])
    expect(e.reported).toEqual([expect.any(RasterBudgetError)])
    expect(e.commits).toEqual([])
    expect(t.rasters.live).toBe(before)
    expect(t.engine.activeDocument?.meta()?.id).toBe('start')
  })

  it('switching runs beside another action and leaves it running', async () => {
    const t = setup()
    const e = editor(t)
    e.setBusy(true)
    const action = vi.fn(async () => {})
    await e.requests.run(action, { switching: true })
    expect(action).toHaveBeenCalledOnce()
    expect(e.isBusy()).toBe(true)
  })

  it('nobody waits for a request that was stopped but never ends', async () => {
    const e = editor(setup())
    const silent = () => new Promise<void>(() => {})
    const cancelled = e.requests.start(silent)
    const settled = vi.fn()
    void e.requests.settled().then(settled)
    await flushPromises()
    expect(settled).not.toHaveBeenCalled()
    expect(cancelled.cancel()).toBe(true)
    await flushPromises()
    expect(settled).toHaveBeenCalledOnce()

    e.requests.start(silent)
    void e.requests.settled().then(settled)
    e.requests.replace()
    await flushPromises()
    expect(settled).toHaveBeenCalledTimes(2)
  })

  it('switching replaces an opening and ends its work', async () => {
    const t = setup()
    await openNow(t, project('start', ['']))
    const e = editor(t)
    const opening = e.open(project('a', ['#ff0000']))
    await flushPromises()
    expect(e.isBusy()).toBe(true)
    e.requests.replace()
    await e.requests.settled()
    expect(e.isBusy()).toBe(false)
    t.decoder.resolve(0)
    await opening
    expect(e.commits).toEqual([])
    expect(t.rasters.live).toBe(1)
  })

  it('shows the missing-engine message instead of failing with a type error', async () => {
    const e = editor(undefined)
    await e.open(project('a', ['']))
    expect(e.reported).toHaveLength(1)
    expect((e.reported[0] as Error).message).toBe(ENGINE_MISSING_MESSAGE)
    expect(e.isBusy()).toBe(false)
  })

  it('stops when the engine is disposed while the request waits', async () => {
    const t = setup()
    await openNow(t, project('start', ['']))
    const e = editor(t)
    const outcome: string[] = []
    const pending = e.open(project('a', ['#ff0000']), outcome)
    await flushPromises()
    t.engine.dispose()
    t.decoder.resolve(0)
    await pending
    expect(outcome).toEqual(['stale'])
    expect(e.commits).toEqual([])
    expect(e.reported).toEqual([])
  })
})

describe('cancelling and committing', () => {
  // Runs one request whose steps wait until the test lets them go on.
  async function creation() {
    const t = setup()
    await openNow(t, project('start', ['']))
    const e = editor(t)
    const gates: Record<string, () => void> = {}
    const at = (name: string) =>
      new Promise<void>((resolve) => (gates[name] = resolve))
    const start = (
      data: DrawingDocument,
      hold: { idle?: boolean; after?: () => unknown } = {},
    ) =>
      e.requests.start(async (current) => {
        await openInEditor(
          {
            engine: {
              get disposed() {
                return t.engine.disposed
              },
              whenIdle: () => (hold.idle ? at('idle') : t.engine.whenIdle()),
              estimateOpen: (d) => t.engine.estimateOpen(d),
              open: (d, o) => t.engine.open(d, o),
            },
            hasOthers: () => false,
            confirm: () => true,
            commit(document) {
              e.commits.push(document.meta().id)
              closeOthers(t, document)
            },
          },
          data,
          current,
        )
        await hold.after?.()
      })
    return { t, e, gates, start }
  }

  it('leaves no trace when cancelled while waiting', async () => {
    const { t, e, gates, start } = await creation()
    const request = start(project('a', ['#ff0000']), { idle: true })
    await flushPromises()
    expect(request.cancel()).toBe(true)
    expect(e.isBusy()).toBe(false)
    gates.idle()
    expect(await request.done).toEqual({ kind: 'cancelled' })
    expect(t.decoder.pending).toBe(0)
    expect(e.commits).toEqual([])
    expect(t.engine.activeDocument?.meta()?.id).toBe('start')
  })

  it('frees the rasters of an open cancelled in the engine', async () => {
    const { t, e, start } = await creation()
    const live = t.rasters.live
    const request = start(project('a', ['', '#ff0000']))
    await flushPromises()
    expect(t.rasters.live).toBeGreaterThan(live)
    expect(request.cancel()).toBe(true)
    expect(request.cancel()).toBe(false)
    expect(t.rasters.live).toBe(live)
    t.decoder.resolve(0)
    expect(await request.done).toEqual({ kind: 'cancelled' })
    expect(e.commits).toEqual([])
    expect(e.reported).toEqual([])
    expect(t.engine.activeDocument?.meta()?.id).toBe('start')
  })

  it('leaves no trace when the document may no longer be shown after decoding', async () => {
    const t = setup()
    await openNow(t, project('start', ['']))
    let changed = false
    const e = editor(t, true, false, () => {
      if (changed) throw new Error('changed meanwhile')
    })
    const opening = e.open(project('a', ['#ff0000']))
    await flushPromises()
    changed = true
    await t.decoder.drain()
    await opening
    expect(e.commits).toEqual([])
    expect(e.reported).toEqual([new Error('changed meanwhile')])
    expect(t.engine.activeDocument?.meta()!.id).toBe('start')
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.rasters.live).toBe(1)
  })

  it('finishes a request that can no longer be cancelled', async () => {
    const { t, e, gates, start } = await creation()
    const request = start(project('a', ['']), {
      after: () => new Promise<void>((r) => (gates.commit = r)),
    })
    await flushPromises()
    expect(t.engine.activeDocument?.meta()?.id).toBe('a')
    expect(request.cancel()).toBe(false)
    expect(e.isBusy()).toBe(true)
    gates.commit()
    expect(await request.done).toEqual({ kind: 'opened' })
    expect(e.commits).toEqual(['a'])
    expect(e.isBusy()).toBe(false)
    expect(request.cancel()).toBe(false)
  })

  it('cancels only the request it belongs to', async () => {
    const { t, e, start } = await creation()
    const older = start(project('a', ['#ff0000']))
    await flushPromises()
    const newer = start(project('b', ['#00ff00']))
    await flushPromises()
    expect(older.cancel()).toBe(false)
    expect(e.isBusy()).toBe(true)
    await t.decoder.drain()
    expect(await older.done).toEqual({ kind: 'cancelled' })
    expect(await newer.done).toEqual({ kind: 'opened' })
    expect(e.commits).toEqual(['b'])
    // Another kind of action is running now; an old handle must not end it.
    e.setBusy(true)
    expect(newer.cancel()).toBe(false)
    expect(e.isBusy()).toBe(true)
    expect(await start(project('c', [''])).done).toEqual({ kind: 'busy' })
  })

  it('finishes the interface steps before a newer request starts', async () => {
    const { t, e, gates, start } = await creation()
    const older = start(project('a', ['']), {
      after: () => new Promise<void>((r) => (gates.commit = r)),
    })
    await flushPromises()
    const newer = start(project('b', ['']))
    await flushPromises()
    // The newer request waits, so both sides still show the same document.
    expect(e.commits).toEqual(['a'])
    expect(t.engine.activeDocument?.meta()?.id).toBe('a')
    gates.commit()
    expect(await older.done).toEqual({ kind: 'opened' })
    expect(await newer.done).toEqual({ kind: 'opened' })
    expect(e.commits).toEqual(['a', 'b'])
    expect(e.isBusy()).toBe(false)
  })

  it('updates the interface when a newer request starts right after the swap', async () => {
    const { t, e, start } = await creation()
    const session = t.engine.onSessionChange
    let newer: ReturnType<typeof start> | undefined
    // The engine announces the new session while its open has not returned.
    t.engine.onSessionChange = (change, document) => {
      session?.(change, document)
      if (change === 'session') newer ??= start(project('b', ['']))
    }
    const older = start(project('a', ['']))
    expect(await older.done).toEqual({ kind: 'opened' })
    expect(await newer!.done).toEqual({ kind: 'opened' })
    expect(e.commits).toEqual(['a', 'b'])
    expect(t.engine.activeDocument?.meta()?.id).toBe('b')
  })

  it('reports a failure to its owner, or as a notice once the document is open', async () => {
    const { t, e, start } = await creation()
    t.failAllocation()
    const refused = await start(project('a', [''])).done
    expect(refused.kind).toBe('failed')
    expect(e.reported).toEqual([])
    expect(e.isBusy()).toBe(false)
    const late = new Error('late')
    const opened = start(project('b', ['']), {
      after: () => Promise.reject(late),
    })
    expect(await opened.done).toEqual({ kind: 'opened' })
    expect(e.reported).toEqual([late])
    expect(t.engine.activeDocument?.meta()?.id).toBe('b')
  })
})
