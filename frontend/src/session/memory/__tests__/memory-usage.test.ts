import { describe, expect, it } from 'vitest'
import { flushPromises } from '../../../editor/test-support/scheduling'
import { createMemoryUsage } from '../memory-usage'
import { openWorkspace } from '../../test-support/project-session'

const NOTHING = {
  encodedLayers: 0,
  history: 0,
  snapshots: 0,
  archives: 0,
  opening: 0,
}
async function setup() {
  const t = await openWorkspace()
  const memory = createMemoryUsage({
    engine: () => t.engine,
    documents: () => t.workspace.documents.value,
  })
  return { ...t, memory }
}

describe('the known memory beside the rasters', () => {
  it('counts a picture once that a running save shares with the document', async () => {
    const t = await setup()
    const a = await t.openStored('a')
    t.draw()
    t.packer.hold()
    const saving = a.save()
    await flushPromises()
    const [image] = a.snapshotImages()
    expect(image).not.toBe('')
    expect(t.memory.usage()).toMatchObject({
      encodedLayers: image.length,
      snapshots: 0,
    })
    // An undo step now holds the picture that the save still needs.
    t.draw(4)
    const { history, snapshots } = t.memory.usage()
    expect(history).toBeGreaterThanOrEqual(image.length)
    expect(snapshots).toBe(0)
    await t.packer.release()
    await saving
    expect(a.snapshotImages()).toEqual([])
  })

  it('is given back when every document is closed', async () => {
    const t = await setup()
    const a = await t.openStored('a')
    t.draw()
    const b = await t.openStored('b')
    t.draw()
    expect(t.memory.usage().history).toBeGreaterThan(0)
    t.workspace.remove(a)
    t.workspace.remove(b)
    expect(t.memory.usage()).toEqual(NOTHING)
    expect(t.rasters.live).toBe(0)
  })

  it('counts pictures that a waiting download holds, each once', async () => {
    const t = await setup()
    const a = await t.openStored('a')
    t.draw()
    const [picture] = a.editor.encodedLayers()
    let end = () => {}
    const waiting = t.memory.whileUsing(
      [picture, 'only here'],
      () => new Promise<void>((resolve) => (end = resolve)),
    )
    expect(t.memory.usage().snapshots).toBe('only here'.length)
    t.workspace.remove(a)
    expect(t.memory.usage().snapshots).toBe(picture.length + 'only here'.length)
    end()
    await waiting
    expect(t.memory.usage()).toEqual(NOTHING)
  })

  it('keeps an archive until storage has answered or failed', async () => {
    const t = await setup()
    let answer = () => {}
    let fail: (error: Error) => void = () => {}
    const slow = () =>
      new Promise<void>((resolve, reject) => {
        answer = resolve
        fail = reject
      })
    const first = t.memory.whileHolding('archives', 100, slow)
    const finish = answer
    const second = t.memory.whileHolding('archives', 30, slow)
    expect(t.memory.usage()).toEqual({ ...NOTHING, archives: 130 })
    finish()
    await first
    expect(t.memory.usage().archives).toBe(30)
    fail(new Error('Full'))
    await expect(second).rejects.toThrow('Full')
    expect(t.memory.usage()).toEqual(NOTHING)
  })
})
