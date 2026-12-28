import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { brush, pen } from '../../../editor/test-support/engine-test-kit'
import { flushPromises } from '../../../editor/test-support/scheduling'
import { bindDocument } from '../../documents/document-binding'
import {
  openSession,
  type ProjectSession,
} from '../../test-support/project-session'
import { createThumbnailRepair } from '../thumbnail-repair'

const entry = {
  id: 'a',
  revision: 'r1',
  title: 'Project a',
  updatedAt: 1,
  preview: 'old',
}

let s: ProjectSession
let newer: boolean
let answer: (size: { width: number; height: number } | null) => void
const store = vi.fn(async () => {})
const measure = vi.fn(
  () =>
    new Promise<{ width: number; height: number } | null>(
      (resolve) => (answer = resolve),
    ),
)
let repair: ReturnType<typeof createThumbnailRepair>
let warn: ReturnType<typeof vi.spyOn>

beforeEach(async () => {
  s = await openSession('a')
  s.document.binding = bindDocument('a', s.engine.session(), entry)
  newer = false
  store.mockReset().mockResolvedValue()
  measure.mockClear()
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  repair = createThumbnailRepair(s.document, {
    isNewerDatabase: () => newer,
    measure,
    store,
  })
})
afterEach(() => warn.mockRestore())

describe('a thumbnail', () => {
  it.each([
    ['of the right shape', { width: 360, height: 270 }],
    ['of another size but the right shape', { width: 40, height: 30 }],
    ['that is one pixel off', { width: 360, height: 271 }],
  ])('%s is left alone', async (_name, size) => {
    const done = repair(entry)
    answer(size)
    await done
    expect(store).not.toHaveBeenCalled()
  })

  it.each([
    ['that does not load', null],
    ['of another shape', { width: 360, height: 720 }],
  ])('%s is made again for the revision it belongs to', async (_name, size) => {
    const live = s.rasters.live
    const done = repair(entry)
    answer(size)
    await done
    expect(store.mock.calls).toEqual([
      [{ id: 'a', revision: 'r1' }, s.engine.preview()],
    ])
    expect(s.rasters.live).toBe(live)
  })

  it('that is missing is made without looking at an image', async () => {
    await repair({ ...entry, preview: undefined })
    expect(measure).not.toHaveBeenCalled()
    expect(store).toHaveBeenCalledOnce()
  })
})

describe('nothing is stored', () => {
  it.each<[string, () => unknown]>([
    ['another document was opened', () => s.openAnother('b')],
    [
      'the same project was opened again',
      async () => {
        s.workspace.remove(s.document)
        await s.open('a')
      },
    ],
    [
      'the open document was connected to its project again',
      () => (s.document.binding = bindDocument('a', s.engine.session(), entry)),
    ],
    [
      'a newer version took its place',
      async () => {
        const { binding } = s.document
        await s.open('a', s.document)
        // Only the session still tells them apart.
        binding.open = true
      },
    ],
    ['the document was left', () => (s.document.binding.open = false)],
    ['something was drawn', () => s.draw()],
    [
      'it was renamed',
      () => {
        s.engine.activeDocument!.updateMeta({ title: 'New' })
      },
    ],
    [
      'it became a copy',
      () => {
        s.document.editor.becomeCopy('copy', 'Copy')
        s.document.binding = bindDocument('copy', s.engine.session(), {
          id: 'copy',
          revision: 'r9',
        })
      },
    ],
    ['a save was refused', () => (s.document.binding.refused = true)],
    [
      'a save stored a new revision',
      () => (s.document.binding.seen = { id: 'a', revision: 'r2' }),
    ],
    ['it may be damaged', () => s.damage()],
    ['the database is newer', () => (newer = true)],
    ['the engine was closed', () => s.engine.dispose()],
  ])('when %s meanwhile', async (_name, happen) => {
    const done = repair(entry)
    await happen()
    answer(null)
    await done
    expect(store).not.toHaveBeenCalled()
  })

  it('for a document that was not opened as this project', async () => {
    s.document.binding = bindDocument('a', s.engine.session(), null)
    await repair(entry)
    s.document.binding = bindDocument('b', s.engine.session(), entry)
    await repair(entry)
    expect(measure).not.toHaveBeenCalled()
    expect(store).not.toHaveBeenCalled()
  })

  it('after a stroke that was still being drawn', async () => {
    const preview = vi.spyOn(s.document.editor, 'preview')
    const done = repair(entry)
    s.engine.begin(pen(2, 2), brush)
    answer(null)
    await flushPromises()
    expect(preview).not.toHaveBeenCalled()
    s.engine.move(pen(5, 3))
    s.engine.end()
    await done
    expect(preview).not.toHaveBeenCalled()
    expect(store).not.toHaveBeenCalled()
  })
})

it('only logs a failure of the picture or of storage', async () => {
  const preview = vi
    .spyOn(s.document.editor, 'preview')
    .mockImplementation(() => {
      throw new Error('No canvas')
    })
  const missing = { ...entry, preview: undefined }
  await repair(missing)
  expect(store).not.toHaveBeenCalled()
  preview.mockRestore()
  store.mockRejectedValue(new Error('Full'))
  await repair(missing)
  expect(warn).toHaveBeenCalledTimes(2)
  s.draw()
  expect(s.engine.canUndo()).toBe(true)
})

it('uses its own document while another one is shown', async () => {
  const done = repair(entry)
  const own = s.document.editor.preview()
  await s.open('b', undefined, ['#00ff00'])
  answer(null)
  await done
  expect(store.mock.calls).toEqual([[{ id: 'a', revision: 'r1' }, own]])
})
