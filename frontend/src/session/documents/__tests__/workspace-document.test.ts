import { describe, expect, it } from 'vitest'
import { openWorkspace } from '../../test-support/project-session'
import {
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
