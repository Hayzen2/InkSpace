import { describe, expect, it } from 'vitest'
import { seeded } from '../../../editor/test-support/seeded-random'
import { openWorkspace } from '../../test-support/project-session'
import type { WorkspaceDocument } from '../workspace-document'

const ids = (t: Awaited<ReturnType<typeof openWorkspace>>) =>
  t.workspace.documents.value.map(({ meta }) => meta.id)

describe('the workspace', () => {
  it('starts empty and adds new documents at the end', async () => {
    const t = await openWorkspace()
    expect(t.workspace.documents.value).toEqual([])
    expect(t.workspace.active.value).toBeNull()
    await t.open('a')
    const b = await t.open('b')
    expect(ids(t)).toEqual(['a', 'b'])
    expect(t.workspace.active.value).toBe(b)
    expect(t.workspace.byProject('b')).toBe(b)
    expect(t.workspace.byProject('c')).toBeUndefined()
  })

  it.each([
    ['first', 0, 'b'],
    ['middle', 1, 'c'],
    ['last', 2, 'b'],
  ])('shows the neighbour of the %s document', async (_name, at, shown) => {
    const t = await openWorkspace()
    const documents = [await t.open('a'), await t.open('b'), await t.open('c')]
    t.workspace.activate(documents[at])
    t.workspace.remove(documents[at])
    expect(t.workspace.active.value!.meta.id).toBe(shown)
    expect(t.engine.activeDocument?.meta()!.id).toBe(shown)
  })

  it('keeps the active document when another one is closed', async () => {
    const t = await openWorkspace()
    const a = await t.open('a')
    const b = await t.open('b')
    t.workspace.remove(a)
    expect(t.workspace.active.value).toBe(b)
    t.workspace.remove(b)
    expect(t.workspace.active.value).toBeNull()
    expect(t.rasters.live).toBe(0)
  })

  it('closes nothing when the neighbour cannot be shown', async () => {
    const t = await openWorkspace()
    await t.open('a')
    const b = await t.open('b')
    t.display.ctx.failWrites = true
    expect(() => t.workspace.remove(b)).toThrow()
    t.display.ctx.failWrites = false
    expect(ids(t)).toEqual(['a', 'b'])
    expect(t.workspace.active.value).toBe(b)
    expect(b.binding.open).toBe(true)
  })

  it('replaces a document in place, with its key and a new session', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    await t.open('b')
    t.draw()
    const newer = await t.open('a', a)
    expect(ids(t)).toEqual(['a', 'b'])
    expect(newer.key).toBe(a.key)
    expect(newer.editor.session).not.toBe(a.editor.session)
    expect(t.workspace.active.value).toBe(newer)
    expect(a.editor.closed).toBe(true)
    expect(a.binding.open).toBe(false)
  })

  it('keeps view, title and unsaved state of each document', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    Object.assign(a.view, { zoom: 53, x: 10, y: -4, fitted: true })
    const b = await t.open('b')
    expect(b.view).toEqual({
      zoom: 100,
      x: 0,
      y: 0,
      rotation: 0,
      mirrorX: false,
      mirrorY: false,
      fitted: false,
    })
    t.engine.activeDocument!.updateMeta({ title: 'Renamed' })
    expect([a.meta.title, b.meta.title]).toEqual(['Project a', 'Renamed'])
    expect([a.dirty, b.dirty]).toEqual([false, true])
    t.workspace.activate(a)
    expect(a.view.zoom).toBe(53)
    expect([a.revision, a.dirty]).toEqual([0, false])
  })

  it.each([1, 2, 3])('agrees with the engine (seed %i)', async (seed) => {
    const t = await openWorkspace()
    const random = seeded(seed)
    const pick = () => {
      const all = t.workspace.documents.value
      return all[Math.floor(random() * all.length)]
    }
    let opened = 0
    const steps: ((document: WorkspaceDocument) => unknown)[] = [
      () => t.openStored(`p${++opened}`),
      (document) => t.workspace.activate(document),
      () => t.draw(),
      (document) => document.saveAsCopy(),
      async (document) => {
        await document.save()
        await t.open(document.binding.projectId, document)
      },
      (document) => t.workspace.remove(document),
    ]
    for (let i = 0; i < 60; i++) {
      const document = pick()
      const step = document ? Math.floor(random() * steps.length) : 0
      // The workspace itself throws when the two disagree.
      await steps[step](document)
      const listed = t.workspace.documents.value
      expect(t.engine.documents()).toHaveLength(listed.length)
      expect(t.engine.activeDocument).toBe(
        t.workspace.active.value?.editor ?? null,
      )
      for (const { meta, binding, editor } of listed) {
        expect(binding.projectId).toBe(meta.id)
        expect(editor.meta().id).toBe(meta.id)
      }
    }
  })
})
