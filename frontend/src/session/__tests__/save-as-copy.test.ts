import { describe, expect, it } from 'vitest'
import { flushPromises } from '../../editor/test-support/scheduling'
import { bindDocument } from '../document-binding'
import { createCopier } from '../save-as-copy'
import {
  openSession,
  type ProjectSession,
} from '../test-support/project-session'

function copying(s: ProjectSession) {
  return createCopier({
    engine: () => s.engine,
    binding: () => s.state.binding,
    queue: s.queue,
    revision: () => s.state.revision,
    save: (document, _preview, seen) =>
      s.store.save({ id: document.id, title: document.title, document }, seen),
    adopted(entry, current) {
      s.state.binding.open = false
      s.state.binding = bindDocument(entry.id, s.engine.session(), entry)
      if (current) s.state.dirty = false
    },
  })
}

async function refusedSession() {
  const s = await openSession()
  s.changed()
  await s.save()
  s.store.changeElsewhere('a')
  s.draw()
  await expect(s.save()).resolves.toBe('refused')
  return s
}

describe('saving as a copy', () => {
  it('stores the copy, then gives the open document its id', async () => {
    const s = await refusedSession()
    const pixels = s.engine.serialize().layers
    await expect(copying(s)()).resolves.toBe('copied')
    const meta = s.engine.meta()!
    expect(meta.id).not.toBe('a')
    expect(meta.title).toBe('Project a copy')
    expect(s.store.entries.get(meta.id)?.document.layers).toEqual(pixels)
    expect(s.store.entries.get('a')?.title).toBe('Elsewhere')
    expect(s.state.dirty).toBe(false)
    expect(s.engine.canUndo()).toBe(true)
    s.changed()
    await expect(s.save()).resolves.toBe('written')
    expect(s.store.entries.size).toBe(2)
  })

  it('keeps the old id and the refusal when storing fails, then works', async () => {
    const s = await refusedSession()
    const copy = copying(s)
    s.store.fail(new Error('full'))
    await expect(copy()).rejects.toThrow('full')
    expect(s.engine.meta()?.id).toBe('a')
    expect(s.state.binding.refused).toBe(true)
    expect(s.state.dirty).toBe(true)
    s.store.fail(null)
    await expect(copy()).resolves.toBe('copied')
    const ids = s.store.attempts.slice(-2).map((c) => c.id)
    expect(ids[0]).toBe(ids[1])
  })

  it('is stored once however often it is asked for', async () => {
    const s = await refusedSession()
    const copy = copying(s)
    s.store.hold()
    const both = [copy(), copy()]
    await flushPromises()
    await s.store.releaseAll()
    await expect(Promise.all(both)).resolves.toEqual(['copied', 'copied'])
    expect(s.store.entries.size).toBe(2)
  })

  it('keeps what was drawn meanwhile as unsaved', async () => {
    const s = await refusedSession()
    s.store.hold()
    const copied = copying(s)()
    await flushPromises()
    s.draw()
    await s.store.releaseAll()
    await expect(copied).resolves.toBe('copied')
    expect(s.state.dirty).toBe(true)
    expect(s.engine.meta()?.id).not.toBe('a')
  })

  it('changes nothing in a document opened meanwhile', async () => {
    const s = await refusedSession()
    s.store.hold()
    const copied = copying(s)()
    await flushPromises()
    await s.openAnother('b')
    await s.store.releaseAll()
    await expect(copied).resolves.toBe('left')
    expect(s.engine.meta()?.id).toBe('b')
    expect(s.store.entries.size).toBe(2)
  })

  it('is refused for a document that may be damaged', async () => {
    const s = await refusedSession()
    await s.damage()
    const attempts = s.store.attempts.length
    await expect(copying(s)()).resolves.toBe('damaged')
    expect(s.store.attempts).toHaveLength(attempts)
    expect(s.engine.meta()?.id).toBe('a')
  })

  it('a warning that appears while the copy is stored survives', async () => {
    const s = await refusedSession()
    s.store.hold()
    const copied = copying(s)()
    await flushPromises()
    await s.damage()
    await s.store.releaseAll()
    await expect(copied).resolves.toBe('copied')
    expect(s.engine.integrity()).toBe('suspect')
    expect(s.state.dirty).toBe(true)
    await expect(s.save()).resolves.toBe('paused')
  })
})
