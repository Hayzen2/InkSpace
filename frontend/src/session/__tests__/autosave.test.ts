import { describe, expect, it } from 'vitest'
import {
  brush,
  openNow,
  pen,
  project,
  setup,
  stroke,
  type EngineSetup,
} from '../../editor/test-support/engine-test-kit'
import type { DrawingDocument } from '../../editor/document/drawing-document'
import { flushPromises } from '../../editor/test-support/pixel-canvas'
import { wasmBrush } from '../../editor/brush/wasm-brush'
import { AUTOSAVE_PAUSED, createAutosaver } from '../autosave'
import { createSaveQueue } from '../save-queue'

// A studio stand-in: dirty flag, revision and status as App.vue keeps them,
// with storage writes recorded and optionally held back.
function studio(t: EngineSetup) {
  const writes: DrawingDocument[] = []
  const statuses: string[] = []
  const held: (() => void)[] = []
  let holdWrites = false
  let failWrites = false
  const state = { revision: 0, dirty: false }
  const autosave = createAutosaver({
    engine: () => t.engine,
    queue: createSaveQueue(),
    write: (data) => {
      writes.push(data)
      if (failWrites) return Promise.reject(new Error('quota'))
      if (!holdWrites) return Promise.resolve()
      return new Promise<void>((resolve) => held.push(resolve))
    },
    status: {
      revision: () => state.revision,
      dirty: () => state.dirty,
      markSaved: () => (state.dirty = false),
      setStatus: (s) => statuses.push(s),
    },
  })
  return {
    save: autosave.save,
    writes,
    statuses,
    state,
    changed() {
      state.revision++
      state.dirty = true
    },
    hold: () => (holdWrites = true),
    fail: () => (failWrites = true),
    release: () => held.shift()!(),
  }
}

describe('autosave', () => {
  it('writes the current document once and marks it saved', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const s = studio(t)
    s.changed()
    const [first, second] = [s.save(), s.save()]
    await expect(first).resolves.toBe('written')
    await expect(second).resolves.toBe('written')
    expect(s.writes).toHaveLength(1)
    expect(s.state.dirty).toBe(false)
    expect(s.statuses).toEqual(['Saving…', 'Saved locally'])
  })

  it('writes nothing without an unsaved change', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const s = studio(t)
    await expect(s.save()).resolves.toBe('clean')
    expect(s.writes).toEqual([])
  })

  it('a deferred autosave writes the snapshot taken after waiting, under the captured project id', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const s = studio(t)
    s.changed()
    t.engine.begin(pen(2, 2), brush)
    const pending = s.save()
    await flushPromises()
    expect(s.writes).toEqual([])
    t.engine.move(pen(6, 4))
    t.engine.end()
    s.changed()
    await expect(pending).resolves.toBe('written')
    expect(s.writes).toHaveLength(1)
    expect(s.writes[0].id).toBe('a')
    expect(s.writes[0]).toEqual(t.engine.serialize())
    expect(s.writes[0].layers[0].png).not.toBe('')
    expect(s.statuses).not.toContain('Save failed')
  })

  it('a deferred autosave keeps its document session', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    const s = studio(t)
    s.changed()
    // An undo is decoding when the save comes due.
    const undo = t.engine.undo()
    const pending = s.save()
    await flushPromises()
    // Another project opens while the save waits.
    const open = t.engine.open(project('b', ['']))
    await expect(open).resolves.toBe('opened')
    t.decoder.resolve(0)
    await undo
    await expect(pending).resolves.toBe('superseded')
    expect(s.writes).toEqual([])
    expect(s.statuses).toEqual([])
  })

  it('a deferred autosave writes nothing when its project is closed and reopened meanwhile', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    const s = studio(t)
    s.changed()
    const undo = t.engine.undo()
    const pending = s.save()
    await flushPromises()
    // Same project id, new document session.
    const reopen = t.engine.open(project('a', ['']))
    await t.decoder.drain()
    await expect(reopen).resolves.toBe('opened')
    await undo
    await expect(pending).resolves.toBe('superseded')
    expect(s.writes).toEqual([])
    expect(s.statuses).toEqual([])
  })

  it('a stale save leaves an unsaved next document unsaved even without a new revision', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const s = studio(t)
    s.hold()
    s.changed()
    const pending = s.save()
    await openNow(t, project('a', ['']))
    // The reopened document is marked unsaved, as an import would be.
    s.state.dirty = true
    s.release()
    await pending
    expect(s.state.dirty).toBe(true)
    expect(s.statuses).toEqual(['Saving…'])
  })

  it('a save due for an earlier session writes nothing', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const due = t.engine.session()
    await openNow(t, project('a', ['']))
    const s = studio(t)
    s.changed()
    await expect(s.save(due)).resolves.toBe('superseded')
    expect(s.writes).toEqual([])
  })

  it('a stale save never marks the next document saved', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const s = studio(t)
    s.hold()
    s.changed()
    const pending = s.save()
    await openNow(t, project('b', ['']))
    // The new document has unsaved changes of its own.
    s.changed()
    s.release()
    await expect(pending).resolves.toBe('written')
    expect(s.state.dirty).toBe(true)
    expect(s.statuses).toEqual(['Saving…'])
  })

  it('a save overtaken by a newer change leaves the document unsaved', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const s = studio(t)
    s.hold()
    s.changed()
    const pending = s.save()
    s.changed()
    s.release()
    await pending
    expect(s.state.dirty).toBe(true)
    expect(s.statuses).toEqual(['Saving…'])
  })

  it('reports a failed write only for the current document', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const s = studio(t)
    s.fail()
    s.changed()
    await expect(s.save()).rejects.toThrow('quota')
    expect(s.statuses).toEqual(['Saving…', 'Save failed'])
    expect(s.state.dirty).toBe(true)
  })

  it('pauses writes while the document integrity is suspect', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    const s = studio(t)
    t.engine.setRasterBrush(
      wasmBrush((pixels) => {
        pixels.fill(255)
      }),
    )
    t.engine.begin(pen(2, 2), { ...brush, spacing: 18 })
    t.rasters.fake.created[0].ctx.failWrites = true
    t.engine.move(pen(5, 3))
    t.decoder.reject(0)
    await flushPromises()
    expect(t.engine.integrity()).toBe('suspect')
    s.changed()
    await expect(s.save()).resolves.toBe('paused')
    expect(s.writes).toEqual([])
    expect(s.statuses).toEqual([AUTOSAVE_PAUSED])
  })

  it('writes nothing when no document is open', async () => {
    const t = setup()
    const s = studio(t)
    s.changed()
    await expect(s.save()).resolves.toBe('clean')
    expect(s.writes).toEqual([])
  })
})
