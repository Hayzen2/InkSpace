import { describe, expect, it } from 'vitest'
import { watch } from 'vue'
import { H, W } from '../../../editor/test-support/engine-test-kit'
import { afterBounds } from '../../../editor/viewport/view-transform'
import { openWorkspace } from '../../test-support/project-session'
import {
  bytesOf,
  markerOf,
  stateText,
  statusOf,
  type WorkspaceDocument,
} from '../workspace-document'

const newer = { id: 'a', title: 'Newer', revision: 'elsewhere', updatedAt: 9 }
const shown = (document: WorkspaceDocument) => [
  statusOf(document),
  stateText(document),
  markerOf(document),
]

describe('what a tab and the status say about a document', () => {
  it('names one state at a time, the most limiting first', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    expect(shown(a)).toEqual(['Saved locally', 'saved', null])
    t.draw()
    expect(shown(a).slice(1)).toEqual(['unsaved changes', 'unsaved'])
    t.store.fail(new Error('Full'))
    await expect(a.save()).rejects.toThrow('Full')
    expect(shown(a)).toEqual(['Save failed', 'save failed', 'attention'])
    a.binding.unanswered = true
    expect(shown(a)).toEqual([
      'Storage is not responding',
      'storage is not responding',
      'attention',
    ])
    a.binding.refused = true
    expect(shown(a)).toEqual([
      'Project deleted',
      'project deleted',
      'attention',
    ])
    a.binding.current = newer
    expect(shown(a)).toEqual([
      'Changed in another tab',
      'changed in another tab',
      'attention',
    ])
    a.markDamaged()
    expect(shown(a)).toEqual([
      'Autosave paused',
      'a layer may be damaged',
      'attention',
    ])
  })

  it('belongs to one document only', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    const b = await t.openStored('b')
    t.draw()
    a.binding.refused = true
    expect([markerOf(a), markerOf(b)]).toEqual(['attention', 'unsaved'])
    await b.save()
    expect([markerOf(a), markerOf(b)]).toEqual(['attention', null])
  })
})

describe('a change of the canvas bounds', () => {
  const smaller = { x: 1, y: 2, width: W - 3, height: H - 2 }

  it('moves the view of its document only', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    const b = await t.openStored('b')
    for (const { view } of [a, b])
      Object.assign(view, { zoom: 250, x: 7, y: -4, rotation: 0.5 })
    const before = { ...b.view }
    const moved = afterBounds(before, { width: W, height: H }, smaller)
    // Both change in one step, or the artwork would jump for a frame.
    const seen: object[] = []
    watch(
      () => b.meta,
      () => seen.push({ ...b.view }),
      { flush: 'sync' },
    )
    t.engine.changeBounds(smaller, 'crop')
    expect(b.view).toEqual(moved)
    expect(seen[0]).toEqual(moved)
    expect(b.meta).toMatchObject({ width: W - 3, height: H - 2 })
    expect(a.view).toEqual(before)
    await t.engine.undo()
    expect(b.view.x).toBeCloseTo(before.x, 9)
    expect(b.view.y).toBeCloseTo(before.y, 9)
  })

  it('leaves pixels that count as memory of the document', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    t.engine.changeBounds(smaller, 'crop')
    const { width, height } = a.meta
    const inUse = () =>
      t.rasters.estimate({
        kind: 'grow',
        current: { width, height, layers: 1 },
      }).live
    expect(bytesOf(a)).toBe(inUse())
    t.engine.addLayer()
    expect(bytesOf(a)).toBe(inUse())
  })
})
