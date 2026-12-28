import { describe, expect, it } from 'vitest'
import { BUSY_MESSAGE, NO_DOCUMENT_MESSAGE } from '../drawing-engine'
import {
  brush,
  openNow,
  pen,
  project,
  setup,
  stroke,
  stateOf,
} from '../../test-support/engine-test-kit'
import { flushPromises } from '../../test-support/scheduling'

describe('DrawingEngine lifecycle guards', () => {
  it('refuses editing with no document and ignores harmless calls', async () => {
    const t = setup()
    expect(() => t.engine.addLayer()).toThrow(NO_DOCUMENT_MESSAGE)
    expect(t.engine.activeDocument).toBeNull()
    expect(t.engine.setActive('x')).toBe(false)
    expect(t.engine.begin(pen(1, 1), brush)).toBe(false)
    await expect(t.engine.undo()).resolves.toBeUndefined()
    expect(t.engine.preview()).toBeUndefined()
  })

  it('refuses structural edits while opening but still serializes the current document', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const pending = t.engine.open(project('b', ['#ff0000']))
    expect(() => t.engine.addLayer()).toThrow(BUSY_MESSAGE)
    expect(() => t.engine.setOpacity('a-L1', 0.2)).toThrow(BUSY_MESSAGE)
    expect(t.engine.activeDocument!.serialize().id).toBe('a')
    await t.decoder.drain()
    await pending
  })

  it('refuses structural edits during a stroke but allows property edits', async () => {
    const t = setup()
    await openNow(t, project('a', ['', '']))
    expect(t.engine.begin(pen(2, 2), brush)).toBe(true)
    expect(stateOf(t.engine)).toBe('drawing')
    expect(() => t.engine.addLayer()).toThrow(BUSY_MESSAGE)
    expect(() => t.engine.activeDocument!.serialize()).toThrow(BUSY_MESSAGE)
    t.engine.rename('a-L1', 'Sketch')
    expect(t.engine.canUndo()).toBe(false)
    t.engine.end()
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.engine.canUndo()).toBe(true)
  })

  it('ends an active stroke before opening another project', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    t.engine.begin(pen(2, 2), brush)
    const pending = t.engine.open(project('b', ['']))
    await expect(pending).resolves.toBe('opened')
    expect(t.engine.canUndo()).toBe(false)
  })

  it('dispose is final, idempotent and silent afterwards', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000', '']))
    const document = t.engine.activeDocument!
    t.engine.dispose()
    t.engine.dispose()
    expect(t.engine.disposed).toBe(true)
    expect(t.rasters.live).toBe(0)
    expect(() => t.engine.addLayer()).toThrow()
    expect(() => document.serialize()).toThrow('closed')
    await expect(t.engine.open(project('b', ['']))).rejects.toThrow()
    expect(t.scheduler.pending).toBe(0)
  })

  it('an open that is decoding when the engine is disposed resolves as disposed', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const pending = t.engine.open(project('b', ['#ff0000', '#00ff00']))
    const events = t.sessionEvents.length
    t.engine.dispose()
    expect(t.rasters.live).toBe(0)
    t.decoder.resolve(0)
    await expect(pending).resolves.toBe('disposed')
    await flushPromises()
    expect(t.decoder.pending).toBe(0)
    expect(t.rasters.live).toBe(0)
    // Only dispose's own state change was reported.
    expect(t.sessionEvents.length).toBe(events + 1)
  })

  it('an open whose decode rejects after dispose resolves as disposed', async () => {
    const t = setup()
    const pending = t.engine.open(project('a', ['#ff0000']))
    t.engine.dispose()
    t.decoder.reject(0)
    await expect(pending).resolves.toBe('disposed')
    expect(stateOf(t.engine)).toBe('disposed')
  })
})

describe('DrawingEngine lifecycle table', () => {
  type State =
    'empty' | 'idle' | 'opening' | 'drawing' | 'restoring' | 'disposed'
  const states: State[] = [
    'empty',
    'idle',
    'opening',
    'drawing',
    'restoring',
    'disposed',
  ]

  // Puts a fresh engine in the given state. Every state with a document has
  // project "a" open with one stroke on its painted layer, so undo has an
  // image to decode.
  async function enter(state: State) {
    const t = setup()
    if (state === 'empty') return t
    await openNow(t, project('a', ['#ff0000', '']))
    t.engine.setActive('a-L1')
    stroke(t)
    if (state === 'opening') void t.engine.open(project('b', ['#00ff00']))
    if (state === 'drawing') t.engine.begin(pen(2, 2), brush)
    if (state === 'restoring') void t.engine.undo()
    if (state === 'disposed') t.engine.dispose()
    expect(stateOf(t.engine)).toBe(state)
    return t
  }

  // Whether an operation ran, or how it was refused.
  type Outcome = 'run' | 'busy' | 'no document' | 'closed' | 'ignored'
  async function outcome(run: () => unknown): Promise<Outcome | unknown> {
    try {
      return await run()
    } catch (error) {
      const message = (error as Error).message
      if (message === BUSY_MESSAGE) return 'busy'
      if (message === NO_DOCUMENT_MESSAGE) return 'no document'
      if (message === 'The drawing engine was closed') return 'closed'
      throw error
    }
  }

  type Setup = Awaited<ReturnType<typeof enter>>
  const table: Record<string, [(t: Setup) => Promise<unknown>, Outcome[]]> = {
    // Columns: empty, idle, opening, drawing, restoring, disposed.
    'stroke begin': [
      async (t) => (t.engine.begin(pen(3, 3), brush) ? 'run' : 'ignored'),
      ['ignored', 'run', 'ignored', 'ignored', 'ignored', 'closed'],
    ],
    'structural edit': [
      async (t) => (t.engine.addLayer(), 'run'),
      ['no document', 'run', 'busy', 'busy', 'busy', 'closed'],
    ],
    'property edit': [
      async (t) => (t.engine.setOpacity('a-L1', 0.5), 'run'),
      ['no document', 'run', 'busy', 'run', 'run', 'closed'],
    ],
    setActive: [
      async (t) => (t.engine.setActive('a-L2') ? 'run' : 'ignored'),
      ['ignored', 'run', 'busy', 'run', 'run', 'closed'],
    ],
    undo: [
      async (t) => {
        // A restore that starts asks for one more decode.
        const pending = t.decoder.pending
        const undo = t.engine.undo()
        const started = t.decoder.pending > pending
        await t.decoder.drain()
        await undo
        return started ? 'run' : 'ignored'
      },
      ['ignored', 'run', 'ignored', 'ignored', 'ignored', 'closed'],
    ],
    'saving the shown document': [
      async (t) => {
        const document = t.engine.activeDocument
        if (!document) return 'ignored'
        return document.serialize().id === 'a' ? 'run' : 'wrong document'
      },
      ['ignored', 'run', 'run', 'busy', 'busy', 'ignored'],
    ],
    'renaming the shown document': [
      async (t) => {
        const document = t.engine.activeDocument
        return document
          ? (document.updateMeta({ title: 'Renamed' }), 'run')
          : 'ignored'
      },
      ['ignored', 'run', 'run', 'run', 'run', 'ignored'],
    ],
    exportPNG: [
      async (t) =>
        (await t.engine.exportPNG()).size > 0 ? 'run' : 'empty file',
      ['no document', 'run', 'run', 'run', 'run', 'closed'],
    ],
    preview: [
      async (t) => (t.engine.preview() === undefined ? 'ignored' : 'run'),
      ['ignored', 'run', 'run', 'run', 'run', 'closed'],
    ],
    pick: [
      async (t) => (t.engine.pick(pen(1, 1)) === undefined ? 'ignored' : 'run'),
      ['ignored', 'run', 'run', 'run', 'run', 'closed'],
    ],
    dispose: [
      async (t) => {
        const was = t.engine.disposed
        t.engine.dispose()
        return was ? 'ignored' : 'run'
      },
      ['run', 'run', 'run', 'run', 'run', 'ignored'],
    ],
  }

  for (const [name, [run, expected]] of Object.entries(table))
    for (const [i, state] of states.entries())
      it(`${name} while ${state}: ${expected[i]}`, async () => {
        const t = await enter(state)
        expect(await outcome(() => run(t))).toBe(expected[i])
      })

  it('open from each state', async () => {
    for (const state of states) {
      const t = await enter(state)
      const result = t.engine.open(project('c', ['']))
      if (state === 'disposed') {
        await expect(result).rejects.toThrow('closed')
        continue
      }
      await t.decoder.drain()
      await expect(result).resolves.toBe('opened')
      expect(t.engine.activeDocument?.meta()?.id).toBe('c')
      expect(stateOf(t.engine)).toBe('idle')
    }
  })
})
