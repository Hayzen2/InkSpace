import { describe, expect, it } from 'vitest'
import { flushPromises } from '../../../editor/test-support/scheduling'
import type { Seen } from '../../../persistence/storage/project-storage'
import { brush, pen } from '../../../editor/test-support/engine-test-kit'
import { noteOwner } from '../../documents/document-owner'
import { createLibraryChanges } from '../library-changes'
import { openWorkspace, type Content } from '../../test-support/project-session'

async function setup() {
  const t = await openWorkspace()
  const a = await t.openStored('a')
  const changes = createLibraryChanges<Content>({
    byProject: t.workspace.byProject,
    close: t.workspace.remove,
    ownWrites: t.ownWrites,
    save: t.store.save,
    remove: t.store.remove,
  })
  const stored = () => t.store.entries.get('a')!
  return {
    ...t,
    a,
    changes,
    stored,
    rename: (title: string, seen: Seen = stored()) =>
      t.queue.inTurn('a', () => {
        const { document } = stored()
        return changes.rename(seen, {
          id: 'a',
          title,
          document: { ...document, title },
        })
      }),
    remove: (owner = noteOwner(a)) =>
      t.queue.inTurn('a', () => changes.remove(stored(), owner)),
  }
}

describe('renaming an open project', () => {
  it.each([false, true])(
    'changes title and revision, but not the unsaved state (%s)',
    async (dirty) => {
      const s = await setup()
      if (dirty) s.draw()
      const { progress } = s.a
      const pixels = s.a.editor.serialize().layers
      await s.rename('New')
      expect(s.a.meta.title).toBe('New')
      expect(s.a.binding.seen!.revision).toBe(s.stored().revision)
      expect([s.a.dirty, s.a.progress]).toEqual([dirty, progress])
      expect(s.a.editor.serialize().layers).toEqual(pixels)
      expect(s.engine.canUndo()).toBe(dirty)
      s.draw()
      await expect(s.a.save()).resolves.toBe('written')
      expect(s.stored().title).toBe('New')
    },
  )

  it('a save that waits behind it takes the new title and revision', async () => {
    const s = await setup()
    s.draw()
    s.store.hold()
    const renaming = s.rename('New')
    const saving = s.a.save()
    await flushPromises()
    expect(s.store.attempts).toHaveLength(2)
    await s.store.releaseAll()
    await renaming
    await expect(saving).resolves.toBe('written')
    expect(s.stored().title).toBe('New')
    expect(s.store.attempts.map(({ title }) => title)).toEqual([
      'Project a',
      'New',
      'New',
    ])
  })

  it('never clears a conflict, but shows the new name in it', async () => {
    const s = await setup()
    s.store.changeElsewhere('a')
    s.changes.markIfOpen('a', s.stored())
    const { seen } = s.a.binding
    await s.rename('New')
    expect(s.a.binding).toMatchObject({ refused: true, seen })
    expect(s.a.binding.current!.title).toBe('New')
    expect(s.a.meta.title).toBe('Project a')
  })

  it('marks a document that did not know the renamed version', async () => {
    const s = await setup()
    s.store.changeElsewhere('a')
    await s.rename('New')
    expect(s.a.binding.refused).toBe(true)
    expect(s.a.meta.title).toBe('Project a')
  })

  it.each(['closed', 'closed and opened again', 'a copy', 'replaced'] as const)(
    'does not touch a document that was %s before the answer',
    async (change) => {
      const s = await setup()
      s.store.hold()
      const renaming = s.rename('New')
      await flushPromises()
      if (change.startsWith('closed')) s.workspace.remove(s.a)
      let current = s.a
      if (change === 'closed and opened again') current = await s.open('a')
      if (change === 'replaced') current = await s.open('a', s.a)
      if (change === 'a copy') {
        // The copy is another project, so it does not wait for the rename.
        const copying = s.a.saveAsCopy()
        await flushPromises()
        await s.store.release(1)
        await expect(copying).resolves.toBe('copied')
      }
      const { meta, binding } = current
      const { seen } = binding
      await s.store.releaseAll()
      await renaming
      expect(s.stored().title).toBe('New')
      expect(current.meta).toEqual(meta)
      expect(current.binding).toBe(binding)
      expect(binding).toMatchObject({ seen, refused: false })
    },
  )

  it.each(['refused', 'failed'] as const)(
    'changes nothing on the document when it is %s',
    async (result) => {
      const s = await setup()
      const { meta } = s.a
      const seen = { ...s.stored() }
      if (result === 'refused') s.store.changeElsewhere('a')
      else s.store.fail(new Error('full'))
      await s.rename('New', seen).catch(() => {})
      expect(s.a.meta).toEqual(meta)
      expect(s.a.binding.seen!.revision).toBe('r1')
      expect(s.a.binding.refused).toBe(result === 'refused')
    },
  )
})

describe('which version a decision covers', () => {
  it('a rename covers saves of this tab, but nothing from elsewhere', async () => {
    const s = await setup()
    const seen = { ...s.stored() }
    for (let i = 0; i < 3; i++) {
      s.draw(i + 2)
      await s.a.save()
      expect(s.changes.isKnown(seen, s.stored())).toBe(true)
    }
    s.store.changeElsewhere('a')
    expect(s.changes.isKnown(seen, s.stored())).toBe(false)
    // A save of this tab after a foreign change does not repair the chain.
    const newer = await s.open('a', s.a)
    newer.changed()
    await newer.save()
    expect(s.changes.isKnown(seen, s.stored())).toBe(false)
  })

  it('a deletion covers only a save of exactly the content seen', async () => {
    const s = await setup()
    const seen = { ...s.stored() }
    expect(s.changes.deletable(seen, undefined)).toBe(seen)
    expect(s.changes.deletable(seen, noteOwner(s.a))).toBe(seen)
    s.draw()
    const owner = noteOwner(s.a)
    await s.a.save()
    expect(s.changes.deletable(seen, owner)).toEqual({
      id: seen.id,
      revision: s.stored().revision,
    })
    expect(s.changes.deletable(seen, undefined)).toBe(seen)
    s.draw(4)
    expect(s.changes.deletable(seen, owner)).toBe(seen)
    await s.a.save()
    expect(s.changes.deletable(seen, owner)).toBe(seen)
  })
})

describe('deleting an open project', () => {
  it('closes its document and no other', async () => {
    const s = await setup()
    const b = await s.openStored('b')
    s.workspace.activate(s.a)
    await s.remove()
    expect(s.workspace.documents.value).toEqual([b])
    expect(s.workspace.active.value).toBe(b)
    expect(s.store.entries.has('a')).toBe(false)
  })

  it('keeps a document that changed before the answer', async () => {
    const s = await setup()
    s.store.hold()
    const removing = s.remove()
    await flushPromises()
    s.draw()
    const saving = s.a.save()
    await s.store.releaseAll()
    await removing
    expect(s.workspace.has(s.a)).toBe(true)
    expect(s.a.binding).toMatchObject({ refused: true, current: null })
    // No save, requested before or after, brings it back.
    await expect(saving).resolves.toBe('refused')
    await expect(s.a.save()).resolves.toBe('refused')
    expect(s.store.entries.has('a')).toBe(false)
  })

  it('keeps a document that is drawn on when the answer arrives', async () => {
    const s = await setup()
    s.store.hold()
    const removing = s.remove()
    await flushPromises()
    s.engine.begin(pen(2, 2), brush)
    await s.store.releaseAll()
    await removing
    s.engine.move(pen(6, 4))
    s.engine.end()
    expect(s.workspace.has(s.a)).toBe(true)
    expect(s.engine.canUndo()).toBe(true)
    expect(s.a.binding).toMatchObject({ refused: true, current: null })
  })

  it('keeps the document when its neighbour cannot be shown', async () => {
    const s = await setup()
    await s.openStored('b')
    s.workspace.activate(s.a)
    s.display.ctx.failWrites = true
    await expect(s.remove()).resolves.toMatchObject({ kind: 'stored' })
    s.display.ctx.failWrites = false
    expect(s.workspace.active.value).toBe(s.a)
    expect(s.a.binding).toMatchObject({ refused: true, current: null })
  })

  it('keeps the document when it fails or is refused', async () => {
    const s = await setup()
    s.store.fail(new Error('blocked'))
    await expect(s.remove()).rejects.toThrow('blocked')
    expect(s.a.binding.refused).toBe(false)
    expect(s.workspace.has(s.a)).toBe(true)
  })
})
