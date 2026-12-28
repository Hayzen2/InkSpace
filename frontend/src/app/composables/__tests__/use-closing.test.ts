import '../../test-support/browser-globals'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '../../../editor/test-support/scheduling'
import { autosaveEnabled } from '../../../shared/preferences'
import { activeDialog, workspace } from '../../../session/studio-session'
import type { WorkspaceDocument } from '../../../session/documents/workspace-document'
import { holdSaves, openStudio } from '../../test-support/open-studio'
import { useClosing } from '../use-closing'

let studio: Awaited<ReturnType<typeof openStudio>>
beforeEach(async () => (studio = await openStudio()))
afterEach(() => {
  studio.close()
  autosaveEnabled.value = true
  activeDialog.value = ''
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function setup() {
  const closed = vi.fn()
  return { closed, ...useClosing(() => undefined, closed) }
}
const changedElsewhere = ({ binding }: WorkspaceDocument) => {
  binding.current = {
    id: binding.projectId,
    revision: 'elsewhere',
    title: 'Stored elsewhere',
    updatedAt: 5,
  }
  binding.refused = true
}
const titles = () => workspace.documents.value.map(({ meta }) => meta.title)

describe('closing several documents at once', () => {
  it('asks about one after the other, and never changes an open question', async () => {
    const a = await studio.open('a')
    const b = await studio.open('b')
    changedElsewhere(b)
    a.changed()
    const release = holdSaves('a')
    const { close, question } = setup()
    const closingA = close(a)
    await flushPromises()
    const closingB = close(b)
    await flushPromises()
    const aboutB = question.value!
    expect(aboutB.document).toBe(b)

    changedElsewhere(a)
    release()
    await a.settled()
    for (let i = 0; i < 10; i++) await flushPromises()
    expect(question.value).toBe(aboutB)
    aboutB.choose('discard')
    await closingB
    await flushPromises()
    expect(question.value!.document).toBe(a)
    expect(titles()).toEqual(['Project a'])
    question.value!.choose('stay')
    await closingA
    expect(titles()).toEqual(['Project a'])
  })

  it('gives an answer only to the document it was about', async () => {
    autosaveEnabled.value = false
    const [a, b] = [await studio.open('a'), await studio.open('b')]
    for (const document of [a, b]) document.changed()
    const { close, question } = setup()
    const closings = [close(a), close(b)]
    await flushPromises()
    const aboutA = question.value!
    expect(aboutA.document).toBe(a)
    aboutA.choose('stay')
    await flushPromises()
    expect(question.value!.document).toBe(b)
    // A second click on the first question comes too late to count.
    aboutA.choose('discard')
    await flushPromises()
    expect(question.value!.document).toBe(b)
    question.value!.choose('stay')
    await Promise.all(closings)
    expect(titles()).toEqual(['Project a', 'Project b'])
    expect([a.dirty, b.dirty]).toEqual([true, true])
  })

  it('lets each one be cancelled while its save is made', async () => {
    vi.useFakeTimers()
    const [a, b] = [await studio.open('a'), await studio.open('b')]
    for (const document of [a, b]) document.changed()
    const releases = ['a', 'b'].map(holdSaves)
    const { close, waiting } = setup()
    const ended = [a, b].map(() => vi.fn())
    void close(a).then(ended[0])
    await vi.advanceTimersByTimeAsync(500)
    void close(b).then(ended[1])
    await vi.advanceTimersByTimeAsync(500)
    waiting.value!.cancel()
    await vi.advanceTimersByTimeAsync(0)
    expect(ended.map(({ mock }) => mock.calls.length)).toEqual([0, 1])
    waiting.value!.cancel()
    await vi.advanceTimersByTimeAsync(0)
    expect(ended[0]).toHaveBeenCalledOnce()
    expect(waiting.value).toBeNull()
    expect(titles()).toEqual(['Project a', 'Project b'])
    // A save that is still being packed would keep its place from the next test.
    for (const release of releases) release()
    await vi.waitFor(() =>
      expect([a, b].some((document) => document.isPending())).toBe(false),
    )
  })
})

describe('a question about a document', () => {
  it('leaves a dialog alone that was opened after the closing began', async () => {
    const a = await studio.open('a')
    a.changed()
    const release = holdSaves('a')
    const { close, question } = setup()
    const closing = close(a)
    await flushPromises()
    activeDialog.value = 'New canvas'
    changedElsewhere(a)
    release()
    await vi.waitFor(() => expect(question.value).not.toBeNull())
    question.value!.choose('stay')
    await closing
    expect(activeDialog.value).toBe('New canvas')
  })

  it('closes the dialog that the closing was started from', async () => {
    autosaveEnabled.value = false
    const a = await studio.open('a')
    a.changed()
    activeDialog.value = 'Studio menu'
    const { close, question } = setup()
    const closing = close(a)
    await flushPromises()
    question.value!.choose('stay')
    await closing
    expect(activeDialog.value).toBe('')
  })

  it('goes away when the document is closed otherwise', async () => {
    autosaveEnabled.value = false
    const a = await studio.open('a')
    a.changed()
    const { close, remove, question } = setup()
    const closing = close(a)
    await flushPromises()
    expect(question.value!.document).toBe(a)
    remove(a)
    await closing
    expect(question.value).toBeNull()
  })

  it('that waits for its turn is not asked when its reason is gone', async () => {
    autosaveEnabled.value = false
    const [a, b] = [await studio.open('a'), await studio.open('b')]
    for (const document of [a, b]) document.changed()
    const { close, question } = setup()
    const closings = [close(a)]
    await flushPromises()
    closings.push(close(b))
    await flushPromises()
    expect(question.value!.document).toBe(a)
    b.dirty = false
    question.value!.choose('stay')
    await Promise.all(closings)
    expect(question.value).toBeNull()
    expect(titles()).toEqual(['Project a'])
  })
})

describe('reloading', () => {
  it('goes on when a document it asks about is closed otherwise', async () => {
    autosaveEnabled.value = false
    const reloaded = vi.fn()
    vi.stubGlobal('location', { reload: reloaded })
    const a = await studio.open('a')
    a.changed()
    const { remove, reload, question } = setup()
    const leaving = reload()
    await flushPromises()
    expect(question.value!.document).toBe(a)
    remove(a)
    expect(await leaving).toBe(true)
    expect(reloaded).toHaveBeenCalledOnce()
  })
})
