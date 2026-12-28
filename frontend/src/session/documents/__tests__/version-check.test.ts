import { describe, expect, it } from 'vitest'
import { flushPromises } from '../../../editor/test-support/scheduling'
import type { ProjectEntry } from '../../../persistence/storage/project-storage'
import { openWorkspace } from '../../test-support/project-session'
import { createVersionCheck } from '../version-check'

async function setup() {
  const t = await openWorkspace()
  const a = await t.openStored('a')
  const answers: ((entry: ProjectEntry | null | Error) => void)[] = []
  const marked: unknown[] = []
  let hidden = false
  const versions = createVersionCheck({
    read: () =>
      new Promise((resolve, reject) =>
        answers.push((entry) =>
          entry instanceof Error ? reject(entry) : resolve(entry),
        ),
      ),
    writesEnded: t.queue.flush,
    isWriting: t.queue.isBusy,
    isHidden: () => hidden,
    marked: (document) => marked.push(document),
  })
  return {
    ...t,
    a,
    versions,
    marked,
    answers,
    hide: (on: boolean) => (hidden = on),
    async answer(entry: ProjectEntry | null | Error) {
      answers.shift()!(entry)
      await flushPromises()
    },
  }
}
const newer = { id: 'a', title: 'Newer', revision: 'elsewhere', updatedAt: 9 }

describe('looking at the stored project', () => {
  it.each([
    ['unsaved', true],
    ['saved', false],
  ])('marks a changed project of a %s document', async (_name, dirty) => {
    const s = await setup()
    if (dirty) s.draw()
    const before = [s.a.meta, s.a.dirty, s.a.revision, s.a.binding.seen]
    const image = s.a.editor.serialize()
    s.versions.check(s.a)
    await flushPromises()
    await s.answer(newer)
    expect(s.a.binding).toMatchObject({ refused: true, current: newer })
    // The known revision stays, so no save can replace the newer project.
    expect([s.a.meta, s.a.dirty, s.a.revision, s.a.binding.seen]).toEqual(
      before,
    )
    expect(s.a.editor.serialize()).toEqual(image)
    expect(s.engine.canUndo()).toBe(dirty)
    s.draw()
    await expect(s.a.save()).resolves.toBe('refused')
    expect(s.store.attempts).toHaveLength(1)
  })

  it('marks a deleted project', async () => {
    const s = await setup()
    s.versions.check(s.a)
    await flushPromises()
    await s.answer(null)
    expect(s.a.binding).toMatchObject({ refused: true, current: null })
  })

  it('reports each change once', async () => {
    const s = await setup()
    for (const entry of [newer, newer, null, null]) {
      s.versions.check(s.a)
      await flushPromises()
      await s.answer(entry)
    }
    expect(s.marked).toEqual([s.a, s.a])
  })

  it('changes nothing for the known version or a failure', async () => {
    const s = await setup()
    s.versions.check(s.a)
    await flushPromises()
    await s.answer(s.store.entries.get('a')!)
    expect(s.a.binding.refused).toBe(false)
    s.versions.check(s.a)
    await flushPromises()
    await s.answer(new Error('closed'))
    expect(s.a.binding.refused).toBe(false)
  })

  it.each(['closed', 'closed and opened again', 'a copy', 'saved'] as const)(
    'ignores an answer for a document that was %s meanwhile',
    async (change) => {
      const s = await setup()
      s.versions.check(s.a)
      await flushPromises()
      if (change.startsWith('closed')) s.workspace.remove(s.a)
      if (change === 'closed and opened again') await s.open('a')
      if (change === 'a copy') await s.a.saveAsCopy()
      if (change === 'saved') {
        s.draw()
        await s.a.save()
      }
      await s.answer(newer)
      for (const { binding } of s.workspace.documents.value)
        expect(binding.refused).toBe(false)
    },
  )

  it('waits for a running save of this tab', async () => {
    const s = await setup()
    s.draw()
    s.store.hold()
    const saving = s.a.save()
    await flushPromises()
    s.versions.check(s.a)
    await flushPromises()
    expect(s.answers).toHaveLength(0)
    await s.store.releaseAll()
    await saving
    expect(s.answers).toHaveLength(1)
    await s.answer(s.store.entries.get('a')!)
    expect(s.a.binding.refused).toBe(false)
  })

  it('reads once more after several messages, and later on a hidden page', async () => {
    const s = await setup()
    for (let i = 0; i < 5; i++) s.versions.check(s.a)
    await flushPromises()
    expect(s.answers).toHaveLength(1)
    await s.answer(s.store.entries.get('a')!)
    expect(s.answers).toHaveLength(1)
    await s.answer(s.store.entries.get('a')!)
    expect(s.answers).toHaveLength(0)
    s.hide(true)
    s.versions.check(s.a)
    await flushPromises()
    expect(s.answers).toHaveLength(0)
    s.hide(false)
    s.versions.pageShown()
    await flushPromises()
    expect(s.answers).toHaveLength(1)
  })
})
