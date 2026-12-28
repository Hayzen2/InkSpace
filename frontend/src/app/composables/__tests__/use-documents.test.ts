import '../../test-support/browser-globals'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { Item } from '../../../services'
import {
  activeDocument,
  busy,
  openRequests,
  workspace,
} from '../../../session/studio-session'
import { holdSaves, openStudio } from '../../test-support/open-studio'
import { useDocuments, type Page } from '../use-documents'

let studio: Awaited<ReturnType<typeof openStudio>>
beforeEach(async () => (studio = await openStudio()))
afterEach(() => {
  studio.close()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const SILENT: Item = {
  id: 'silent',
  revision: 'r1',
  title: 'Silent',
  source: 'Local',
  updatedAt: 1,
}

describe('an opening without an answer from storage', () => {
  async function openSilent() {
    vi.useFakeTimers()
    const a = await studio.open('a')
    await studio.open('b')
    const documents = useDocuments(ref<Page>('Studio'), () => undefined, {
      applyDeletion() {},
    })
    // Opening waits for the writes of the same project first.
    holdSaves(SILENT.id)
    void documents.openItem(SILENT)
    return { a, documents }
  }

  it('is offered to be cancelled after a while', async () => {
    const { documents } = await openSilent()
    await vi.advanceTimersByTimeAsync(3900)
    expect(documents.slowOpen.value).toBeNull()
    await vi.advanceTimersByTimeAsync(200)
    expect(documents.slowOpen.value).not.toBeNull()
    documents.cancelSlowOpen()
    expect(documents.slowOpen.value).toBeNull()
    expect(busy.value).toBe(false)
  })

  it.each([
    ['before', 2000],
    ['after', 5000],
  ])('is forgotten when the user went on %s that', async (_, wait) => {
    const { a, documents } = await openSilent()
    await vi.advanceTimersByTimeAsync(wait)
    void documents.activate(a)
    await vi.advanceTimersByTimeAsync(20)
    expect(activeDocument.value).toBe(a)
    expect(documents.slowOpen.value).toBeNull()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(documents.slowOpen.value).toBeNull()
  })

  it('is forgotten when another way of leaving replaced it', async () => {
    const { documents } = await openSilent()
    await vi.advanceTimersByTimeAsync(5000)
    openRequests.replace()
    await vi.advanceTimersByTimeAsync(0)
    expect(documents.slowOpen.value).toBeNull()
  })
})

it('shows the open document instead of opening its project a second time', async () => {
  const a = await studio.open('a')
  await studio.open('b')
  const documents = useDocuments(ref<Page>('Library'), () => undefined, {
    applyDeletion() {},
  })
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(
    'a' as ReturnType<typeof crypto.randomUUID>,
  )
  const { width, height } = a.meta
  const outcome = await documents.create({
    title: 'Same project',
    width,
    height,
    dpi: 96,
    background: '#ffffff',
  }).done
  expect(outcome.kind).not.toBe('failed')
  expect(activeDocument.value).toBe(a)
  expect(workspace.documents.value).toHaveLength(2)
  expect(studio.engine.activeDocument).toBe(a.editor)
})
