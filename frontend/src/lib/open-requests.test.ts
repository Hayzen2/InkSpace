import { describe, expect, it, vi } from 'vitest'
import {
  openNow,
  project,
  setup,
  W,
  H,
  type EngineSetup,
} from '../editor/engine-test-kit'
import { flushPromises } from '../editor/test-support'
import {
  ENGINE_MISSING_MESSAGE,
  createOpenRequests,
  openInEditor,
  overBudgetQuestion,
  type Current,
} from './open-requests'
import type { DrawingDocument } from '../editor/model'

// The App.vue side of an open: a request runner plus the steps it gives to
// `openInEditor`, recording what each step did.
function editor(t: EngineSetup | undefined, confirmAnswer = true) {
  let busy = false
  const reported: unknown[] = []
  const commits: string[] = []
  const saves: string[] = []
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
            saveCurrent: async () =>
              void saves.push(t?.engine.meta()?.id ?? 'none'),
            confirm: (q) => (questions.push(q), confirmAnswer),
            commit: () => void commits.push(t!.engine.meta()!.id),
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
    saves,
    questions,
    isBusy: () => busy,
    setBusy: (on: boolean) => (busy = on),
  }
}

describe('open requests', () => {
  it('a superseded open request never commits its engine open', async () => {
    const t = setup()
    await openNow(t, project('start', ['']))
    const e = editor(t)
    const firstOutcome: string[] = []
    const first = e.open(project('a', ['#ff0000']), firstOutcome)
    await flushPromises()
    expect(t.engine.state()).toBe('opening')
    const second = e.open(project('b', ['#00ff00']))
    // The older decode finishes first; its open must not commit.
    t.decoder.resolve(0)
    await first
    expect(firstOutcome).toEqual(['stale'])
    await t.decoder.drain()
    await second
    expect(e.commits).toEqual(['b'])
    expect(t.engine.meta()?.id).toBe('b')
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
    expect(t.engine.meta()?.id).toBe('start')
    expect(t.engine.state()).toBe('idle')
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
    expect(t.engine.meta()?.id).toBe('start')
    expect(t.rasters.live).toBe(1)
  })

  it('a request superseded during its pre-switch save stops before opening', async () => {
    const t = setup()
    await openNow(t, project('start', ['']))
    let releaseSave!: () => void
    let calls = 0
    const requests = createOpenRequests({
      engine: () => t.engine,
      busy: () => false,
      setBusy: () => {},
      report: () => {},
    })
    const opened: string[] = []
    const steps = {
      engine: t.engine,
      saveCurrent: () =>
        calls++ === 0
          ? new Promise<void>((r) => (releaseSave = r))
          : Promise.resolve(),
      confirm: () => true,
      commit: () => void opened.push(t.engine.meta()!.id),
    }
    const outcomes: string[] = []
    const first = requests.run(async (current) => {
      outcomes.push(
        await openInEditor(steps, project('a', ['#ff0000']), current),
      )
    })
    await flushPromises()
    const second = requests.run(async (current) => {
      outcomes.push(await openInEditor(steps, project('b', ['']), current))
    })
    await second
    releaseSave()
    await first
    expect(outcomes).toEqual(['opened', 'stale'])
    expect(opened).toEqual(['b'])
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
