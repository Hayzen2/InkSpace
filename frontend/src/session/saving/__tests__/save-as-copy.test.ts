import { describe, expect, it } from 'vitest'
import { flushPromises } from '../../../editor/test-support/scheduling'
import { openSession, openWorkspace } from '../../test-support/project-session'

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
    const pixels = s.engine.activeDocument!.serialize().layers
    await expect(s.document.saveAsCopy()).resolves.toBe('copied')
    const meta = s.engine.activeDocument!.meta()
    expect(s.document.meta).toEqual(meta)
    expect(s.workspace.documents.value).toEqual([s.document])
    expect(meta.id).not.toBe('a')
    expect(meta.title).toBe('Project a copy')
    expect(s.store.entries.get(meta.id)?.document.layers).toEqual(pixels)
    expect(s.store.entries.get('a')?.title).toBe('Elsewhere')
    expect(s.document.dirty).toBe(false)
    expect(s.engine.canUndo()).toBe(true)
    s.changed()
    await expect(s.save()).resolves.toBe('written')
    expect(s.store.entries.size).toBe(2)
  })

  it('keeps the old id and the refusal when storing fails, then works', async () => {
    const s = await refusedSession()
    const copy = () => s.document.saveAsCopy()
    s.store.fail(new Error('full'))
    await expect(copy()).rejects.toThrow('full')
    expect(s.engine.activeDocument?.meta()?.id).toBe('a')
    expect(s.document.binding.refused).toBe(true)
    expect(s.document.dirty).toBe(true)
    s.store.fail(null)
    await expect(copy()).resolves.toBe('copied')
    const ids = s.store.attempts.slice(-2).map((c) => c.id)
    expect(ids[0]).toBe(ids[1])
  })

  it('is stored once however often it is asked for', async () => {
    const s = await refusedSession()
    const copy = () => s.document.saveAsCopy()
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
    const copied = s.document.saveAsCopy()
    await flushPromises()
    s.draw()
    await s.store.releaseAll()
    await expect(copied).resolves.toBe('copied')
    expect(s.document.dirty).toBe(true)
    expect(s.engine.activeDocument?.meta()?.id).not.toBe('a')
  })

  it('changes nothing in a document opened meanwhile', async () => {
    const s = await refusedSession()
    s.store.hold()
    const copied = s.document.saveAsCopy()
    await flushPromises()
    await s.openAnother('b')
    await s.store.releaseAll()
    await expect(copied).resolves.toBe('left')
    expect(s.engine.activeDocument?.meta()?.id).toBe('b')
    expect(s.store.entries.size).toBe(2)
  })

  it('is refused for a document that may be damaged', async () => {
    const s = await refusedSession()
    await s.damage()
    const attempts = s.store.attempts.length
    await expect(s.document.saveAsCopy()).resolves.toBe('damaged')
    expect(s.store.attempts).toHaveLength(attempts)
    expect(s.engine.activeDocument?.meta()?.id).toBe('a')
  })

  it('a warning that appears while the copy is stored survives', async () => {
    const s = await refusedSession()
    s.store.hold()
    const copied = s.document.saveAsCopy()
    await flushPromises()
    await s.damage()
    await s.store.releaseAll()
    await expect(copied).resolves.toBe('copied')
    expect(s.engine.activeDocument!.integrity).toBe('suspect')
    expect(s.document.dirty).toBe(true)
    await expect(s.save()).resolves.toBe('paused')
  })

  it('completes in its own document when another one is shown meanwhile', async () => {
    const s = await refusedSession()
    s.packer.hold()
    const copied = s.document.saveAsCopy()
    const b = await s.open('b')
    s.draw()
    const before = [b.meta, b.binding, b.dirty]
    await s.packer.release()
    await expect(copied).resolves.toBe('copied')
    expect(s.document.meta.title).toBe('Project a copy')
    expect(s.document.binding.projectId).toBe(s.document.meta.id)
    expect([b.meta, b.binding, b.dirty]).toEqual(before)
    expect(s.workspace.active.value).toBe(b)
    s.workspace.activate(s.document)
    expect(s.engine.canUndo()).toBe(true)
  })

  it('stores nothing when the document is closed while it is packed', async () => {
    const s = await refusedSession()
    s.packer.hold()
    const copied = s.document.saveAsCopy()
    await flushPromises()
    s.workspace.remove(s.document)
    await s.packer.release()
    await expect(copied).resolves.toBe('left')
    expect(s.store.entries.size).toBe(1)
  })

  it('hears nothing of a failed save of the original', async () => {
    const t = await openWorkspace({ autosaves: true })
    const a = await t.openStored('a')
    t.draw()
    t.store.hold()
    a.autosave()
    await flushPromises()
    const copied = a.saveAsCopy()
    await flushPromises()
    await t.store.release(1)
    await expect(copied).resolves.toBe('copied')
    t.store.fail(new Error('Full'))
    await t.store.release()
    expect(t.reported).toEqual([])
    expect(a.progress).toBe('Saved locally')
  })
})
