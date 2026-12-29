import { describe, expect, it, vi } from 'vitest'
import { brush, pen } from '../../../editor/test-support/engine-test-kit'
import { flushPromises } from '../../../editor/test-support/scheduling'
import { AUTOSAVE_PAUSED } from '../autosave'
import { openSession, openWorkspace } from '../../test-support/project-session'

describe('autosave', () => {
  it('writes the current document once and marks it saved', async () => {
    const s = await openSession()
    s.changed()
    const [first, second] = [s.save(), s.save()]
    await expect(first).resolves.toBe('written')
    await expect(second).resolves.toBe('written')
    expect(s.store.attempts).toHaveLength(1)
    expect(s.document.dirty).toBe(false)
    expect(s.statuses).toEqual(['Unsaved', 'Saving…', 'Saved locally'])
  })

  it('writes nothing without an unsaved change', async () => {
    const s = await openSession()
    await expect(s.save()).resolves.toBe('clean')
    expect(s.store.attempts).toEqual([])
  })

  it('a deferred autosave writes the snapshot taken after waiting, under the captured project id', async () => {
    const s = await openSession()
    s.changed()
    s.engine.begin(pen(2, 2), brush)
    const pending = s.save()
    await flushPromises()
    expect(s.store.attempts).toEqual([])
    s.engine.move(pen(6, 4))
    s.engine.end()
    await expect(pending).resolves.toBe('written')
    expect(s.store.attempts).toHaveLength(1)
    const [written] = s.store.attempts
    expect(written.id).toBe('a')
    expect(written.document).toEqual(s.document.editor.serialize())
    expect(written.document.layers[0].png).not.toBe('')
    expect(s.statuses).not.toContain('Save failed')
  })

  it('a deferred autosave keeps its document session', async () => {
    const s = await openSession()
    s.draw()
    s.statuses.length = 0
    // An undo is decoding when the save comes due.
    const undo = s.engine.undo()
    const pending = s.save()
    await flushPromises()
    // Another project replaces it while the save waits.
    const next = await s.openAnother('b')
    await undo
    await expect(pending).resolves.toBe('superseded')
    expect(s.store.attempts).toEqual([])
    expect(s.statuses).toEqual([])
    expect(next.progress).toBe('Unsaved')
  })

  it('a deferred autosave writes nothing when its project is closed and reopened meanwhile', async () => {
    const s = await openSession()
    s.changed()
    await s.save()
    s.draw()
    s.statuses.length = 0
    const undo = s.engine.undo()
    const pending = s.save()
    await flushPromises()
    // Same project id, new document session.
    s.workspace.remove(s.document)
    const reopened = await s.open('a')
    await undo
    await expect(pending).resolves.toBe('superseded')
    expect(s.store.attempts).toHaveLength(1)
    expect(s.statuses).toEqual([])
    expect(reopened.dirty).toBe(false)
  })

  it('a stale save leaves an unsaved next document unsaved even without a new revision', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const pending = s.save()
    await flushPromises()
    s.workspace.remove(s.document)
    // The reopened document is unsaved, as an import would be.
    const next = await s.open('a')
    await s.store.releaseAll()
    await pending
    expect(next.dirty).toBe(true)
    expect(next.progress).toBe('Unsaved')
  })

  it('a stale save never marks the next document saved', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const pending = s.save()
    await flushPromises()
    const next = await s.openAnother('b')
    next.changed()
    await s.store.releaseAll()
    await expect(pending).resolves.toBe('written')
    expect(next.dirty).toBe(true)
    expect(next.binding.seen).toBeNull()
  })

  it('a save overtaken by a newer change leaves the document unsaved', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const pending = s.save()
    await flushPromises()
    s.changed()
    await s.store.releaseAll()
    await pending
    expect(s.document.dirty).toBe(true)
    expect(s.statuses).toEqual(['Unsaved', 'Saving…', 'Unsaved'])
  })

  it('reports a failed write only for the current document', async () => {
    const s = await openSession()
    s.store.fail(new Error('quota'))
    s.changed()
    await expect(s.save()).rejects.toThrow('quota')
    expect(s.statuses).toEqual(['Unsaved', 'Saving…', 'Save failed'])
    expect(s.document.dirty).toBe(true)
  })

  it('pauses writes while the document integrity is suspect', async () => {
    const s = await openSession()
    await s.damage()
    expect(s.document.editor.integrity).toBe('suspect')
    s.changed()
    await expect(s.save()).resolves.toBe('paused')
    expect(s.store.attempts).toEqual([])
    expect(s.statuses.at(-1)).toBe(AUTOSAVE_PAUSED)
  })

  it('writes nothing for a closed document', async () => {
    const s = await openSession()
    s.changed()
    s.workspace.remove(s.document)
    await expect(s.save()).resolves.toBe('clean')
    expect(s.store.attempts).toEqual([])
  })
})

describe('the snapshot of a save', () => {
  it('is taken at its turn, once for many changes, with the last title', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const first = s.save()
    await flushPromises()
    const serialize = countSerializing(s.document)
    const later: Promise<unknown>[] = []
    for (let i = 1; i <= 10; i++) {
      s.document.editor.updateMeta({ title: `Title ${i}` })
      later.push(s.save())
    }
    await flushPromises()
    expect(serialize.count).toBe(0)
    await s.store.releaseAll()
    await first
    await Promise.all(later)
    expect(serialize.count).toBe(1)
    expect(s.store.attempts.map((c) => c.title)).toEqual([
      'Project a',
      'Title 10',
    ])
    expect(s.document.dirty).toBe(false)
  })

  it('does not change while it is packed', async () => {
    const s = await openSession()
    s.changed()
    s.packer.hold()
    const pending = s.save()
    await flushPromises()
    const before = s.document.editor.serialize()
    s.draw()
    s.document.editor.updateMeta({ title: 'Later' })
    await s.packer.release()
    await expect(pending).resolves.toBe('written')
    expect(s.store.entries.get('a')!.document).toEqual(before)
    expect(s.document.dirty).toBe(true)
  })

  it('comes from the document of the request, not from the active one', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    const blocker = await t.open('blocker')
    t.packer.hold()
    const blocking = blocker.save()
    await flushPromises()
    t.workspace.activate(a)
    t.draw()
    const pending = a.save()
    const b = await t.open('b')
    t.draw()
    a.editor.updateMeta({ title: 'Latest' })
    const expected = a.editor.serialize()
    await t.packer.release()
    await t.packer.release()
    await expect(pending).resolves.toBe('written')
    await blocking
    expect(t.store.entries.get('a')!.document).toEqual(expected)
    expect(t.store.entries.has('b')).toBe(false)
    expect(b.dirty).toBe(true)
  })

  it('is never taken during a stroke, and the place goes to the next document', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    const blocker = await t.open('blocker')
    t.packer.hold()
    const blocking = blocker.save()
    await flushPromises()
    t.workspace.activate(a)
    a.changed()
    const drawn = a.save()
    await flushPromises()
    t.engine.begin(pen(2, 2), brush)
    const c = await openBehind(t)
    const other = c.save()
    t.packer.log.length = 0
    await t.packer.release()
    await blocking
    expect(t.packer.log).toEqual(['c'])
    t.engine.end()
    await t.packer.release()
    await other
    await flushPromises()
    expect(t.packer.log).toEqual(['c', 'a'])
    await t.packer.release()
    await expect(drawn).resolves.toBe('written')
  })

  it.each(['closed', 'a copy'] as const)(
    'is not taken when the document is %s before its turn',
    async (change) => {
      const t = await openWorkspace()
      const a = await t.openStored('a')
      const blocker = await t.open('blocker')
      t.packer.hold()
      const blocking = blocker.save()
      await flushPromises()
      a.changed()
      const pending = a.save()
      if (change === 'closed') t.workspace.remove(a)
      const copying = change === 'a copy' ? a.saveAsCopy() : undefined
      t.packer.log.length = 0
      // The copy is asked for first here, so it takes the binding of the request.
      if (copying) a.binding.open = false
      await t.packer.release()
      await blocking
      await expect(pending).resolves.toBe('superseded')
      expect(t.packer.log).toEqual([])
      expect(t.store.entries.get('a')!.revision).toBe('r1')
      await copying
    },
  )

  it('of a request the app made ends when autosave is turned off, unless the user asked too', async () => {
    const t = await openWorkspace({ autosaves: true })
    const [a, b] = [await t.openStored('a'), await t.openStored('b')]
    const blocker = await t.open('blocker')
    t.packer.hold()
    const blocking = blocker.save()
    await flushPromises()
    for (const document of [a, b]) {
      document.changed()
      document.autosave()
    }
    const asked = b.save()
    for (const document of [a, b]) document.stopAutosave()
    await t.packer.release()
    await blocking
    await t.packer.release()
    await expect(asked).resolves.toBe('written')
    await a.settled()
    expect(a.dirty).toBe(true)
    expect(t.store.entries.get('a')!.revision).toBe('r1')
    t.packer.log.length = 0
    const again = a.save()
    await flushPromises()
    await t.packer.release()
    await expect(again).resolves.toBe('written')
  })
})

describe('saves of several documents', () => {
  it('prepare one at a time, and the write of one holds up no other', async () => {
    const t = await openWorkspace()
    const documents = []
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f'])
      documents.push(await t.open(id))
    t.packer.hold()
    t.store.hold()
    const saves = documents.map((document) => document.save())
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
      await flushPromises()
      expect(t.packer.log.at(-1)).toBe(id)
      expect(t.packer.held).toBe(1)
      await t.packer.release()
    }
    // Every write was asked for although none has an answer.
    expect(t.store.held).toBe(6)
    await t.store.releaseAll()
    await Promise.all(saves)
    expect(documents.every((document) => !document.dirty)).toBe(true)
  })

  it('two at a time when two places are allowed', async () => {
    const t = await openWorkspace({ places: 2 })
    const documents = [await t.open('a'), await t.open('b'), await t.open('c')]
    t.packer.hold()
    const saves = documents.map((document) => document.save())
    await flushPromises()
    expect(t.packer.log).toEqual(['a', 'b'])
    await t.packer.release()
    expect(t.packer.log).toEqual(['a', 'b', 'c'])
    await t.packer.release()
    await t.packer.release()
    await Promise.all(saves)
  })

  it('a snapshot that cannot be taken is a failed save', async () => {
    const t = await openWorkspace()
    const a = await t.open('a')
    vi.spyOn(a.editor, 'serialize').mockImplementationOnce(() => {
      throw new Error('no picture')
    })
    await expect(a.save()).rejects.toThrow('no picture')
    expect([a.progress, a.failure]).toEqual(['Save failed', 'no picture'])
    await expect(a.save()).resolves.toBe('written')
  })

  it('a failed preparation is a failed save of that document only', async () => {
    const t = await openWorkspace()
    const [a, b] = [await t.open('a'), await t.open('b')]
    t.packer.hold()
    const failed = expect(a.save()).rejects.toThrow('too large')
    const other = b.save()
    await flushPromises()
    await t.packer.release(new Error('too large'))
    await failed
    await t.packer.release()
    await expect(other).resolves.toBe('written')
    expect([a.progress, a.dirty]).toEqual(['Save failed', true])
    expect([b.progress, b.dirty]).toEqual(['Saved locally', false])
  })

  it.each(['stored', 'failed', 'refused'] as const)(
    'a late result (%s) changes only its own document',
    async (result) => {
      const t = await openWorkspace()
      const a = await t.openStored('a')
      const b = await t.openStored('b')
      t.workspace.activate(a)
      t.draw()
      t.store.hold()
      const late = a.save().catch(() => 'failed')
      await flushPromises()
      t.workspace.activate(b)
      t.draw()
      const before = [b.meta, b.revision, b.dirty, b.progress, b.binding.seen]
      if (result === 'failed') t.store.fail(new Error('full'))
      if (result === 'refused') t.store.changeElsewhere('a')
      await t.store.releaseAll()
      const expected = {
        stored: 'written',
        failed: 'failed',
        refused: 'refused',
      }
      expect(await late).toBe(expected[result])
      expect([b.meta, b.revision, b.dirty, b.progress, b.binding.seen]).toEqual(
        before,
      )
      expect(b.binding.refused).toBe(false)
      expect(a.binding.refused).toBe(result === 'refused')
      expect(a.dirty).toBe(result !== 'stored')
      t.store.fail(null)
      await expect(b.save()).resolves.toBe('written')
      expect(t.store.entries.get('b')!.document.id).toBe('b')
    },
  )

  it('have no more timers than unsaved documents', async () => {
    const t = await openWorkspace({ autosaves: true })
    const [a, b] = [await t.openStored('a'), await t.openStored('b')]
    const writes = t.store.attempts.length
    a.changed()
    a.changed()
    b.changed()
    t.workspace.remove(b)
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(t.store.attempts.slice(writes).map((c) => c.id)).toEqual(['a'])
  })
})

type Setup = Awaited<ReturnType<typeof openWorkspace>>

// An unsaved document behind the active one, which may be drawing.
async function openBehind(t: Setup) {
  const active = t.workspace.active.value!
  t.engine.end()
  const document = await t.open('c')
  t.workspace.activate(active)
  t.engine.begin(pen(2, 2), brush)
  return document
}

function countSerializing(document: Setup['workspace']['active']['value']) {
  const { editor } = document!
  const original = editor.serialize.bind(editor)
  const calls = { count: 0 }
  editor.serialize = () => (calls.count++, original())
  return calls
}
