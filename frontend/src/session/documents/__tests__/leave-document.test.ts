import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isSafeToClose,
  settleAll,
  settleDocument,
  stillDecided,
  unsafeReasons,
  type LeaveChoice,
  type LeaveQuestion,
  type UnsafeReason,
} from '../leave-document'
import { ANSWER_LIMIT_MS } from '../../saving/storage-answer'
import {
  openWorkspace,
  wait,
  type WorkspaceSetup,
} from '../../test-support/project-session'
import type { WorkspaceDocument } from '../workspace-document'

beforeEach(
  () => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }),
)
afterEach(() => void vi.useRealTimers())

// Answers the questions in order. Without an answer left, a question stays open until
// it is withdrawn.
function user(
  t: WorkspaceSetup,
  ...choices: (
    LeaveChoice | ((document: WorkspaceDocument | null) => Promise<LeaveChoice>)
  )[]
) {
  const asked: { id: string | null; reasons: UnsafeReason[] }[] = []
  let cancelled = false
  return {
    asked,
    cancel: () => (cancelled = true),
    steps: {
      cancelled: () => cancelled,
      autosaves: () => t.preferences.autosaves,
      ask({ document, reasons }: LeaveQuestion, withdrawn: AbortSignal) {
        asked.push({ id: document?.meta.id ?? null, reasons })
        const choice = choices.shift()
        if (typeof choice === 'function') return choice(document)
        if (choice) return Promise.resolve(choice)
        return new Promise<LeaveChoice>((resolve) =>
          withdrawn.addEventListener('abort', () => resolve('again')),
        )
      },
    },
  }
}
const CLOSING = { leaving: 'closing', several: false } as const
const settle = (
  document: WorkspaceDocument,
  { steps }: ReturnType<typeof user>,
) => settleDocument(document, steps, CLOSING)

describe('safe to close', () => {
  it('is a stored document without anything pending', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    expect(isSafeToClose(a)).toBe(true)
    t.draw()
    expect(isSafeToClose(a)).toBe(false)
    expect(unsafeReasons(a)).toEqual(['unsaved'])
  })

  it('is not one with a running save or copy, a mark or silent storage', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    t.store.hold()
    const copy = a.saveAsCopy()
    await vi.waitFor(() => expect(t.store.held).toBe(1))
    expect(unsafeReasons(a)).toEqual([])
    expect(isSafeToClose(a)).toBe(false)
    await t.store.releaseAll()
    await copy
    expect(isSafeToClose(a)).toBe(true)
    a.binding.unanswered = true
    expect(unsafeReasons(a)).toEqual(['unanswered'])
    a.binding.refused = true
    expect(unsafeReasons(a)).toEqual(['deleted', 'unanswered'])
  })

  it('names all problems at once, damage first', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    await t.damage()
    a.binding.refused = true
    a.binding.unanswered = true
    expect(unsafeReasons(a)).toEqual(['damaged', 'deleted', 'unanswered'])
    a.binding.unanswered = false
    expect(unsafeReasons(a)).toEqual(['damaged', 'deleted'])
  })
})

describe('closing a document', () => {
  it('asks nothing when it is safe', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    const u = user(t)
    await expect(settle(a, u)).resolves.toBe('safe')
    expect(u.asked).toEqual([])
    expect(t.store.attempts).toHaveLength(1)
  })

  it('saves first with autosave, including a change made meanwhile', async () => {
    const t = await openWorkspace({ autosaves: true })
    const a = await t.openStored('a')
    t.draw()
    t.store.hold()
    const u = user(t)
    const settled = settle(a, u)
    await vi.waitFor(() => expect(t.store.held).toBe(1))
    t.draw(4)
    await t.store.releaseAll()
    await expect(settled).resolves.toBe('safe')
    expect(u.asked).toEqual([])
    expect(t.store.entries.get('a')!.document).toEqual(a.editor.serialize())
  })

  it('asks about unsaved changes without autosave', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    t.draw()
    const stay = user(t, 'stay')
    await expect(settle(a, stay)).resolves.toBe('stay')
    expect(stay.asked).toEqual([{ id: 'a', reasons: ['unsaved'] }])
    expect(t.store.attempts).toHaveLength(1)
    const discard = user(t, 'discard')
    const decision = await settle(a, discard)
    if (typeof decision === 'string') throw new Error(decision)
    expect(stillDecided(a, decision)).toBe(true)
    t.draw(4)
    expect(stillDecided(a, decision)).toBe(false)
    await expect(settle(a, user(t, 'save'))).resolves.toBe('safe')
    expect(t.store.attempts).toHaveLength(2)
  })

  it('asks after a failed save, and again after another one', async () => {
    const t = await openWorkspace({ autosaves: true })
    const a = await t.openStored('a')
    t.draw()
    t.store.fail(new Error('Browser storage full.'))
    const u = user(t, 'save', async () => {
      t.store.fail(null)
      return 'save'
    })
    await expect(settle(a, u)).resolves.toBe('safe')
    expect(u.asked).toEqual([
      { id: 'a', reasons: ['failed'] },
      { id: 'a', reasons: ['failed'] },
    ])
    expect(a.failure).toBe('Browser storage full.')
  })

  it('asks about a project changed elsewhere even without unsaved changes', async () => {
    const t = await openWorkspace({ autosaves: true })
    const a = await t.openStored('a')
    a.binding.refused = true
    const u = user(t, async (document) => {
      await document!.saveAsCopy()
      return 'again'
    })
    await expect(settle(a, u)).resolves.toBe('safe')
    expect(u.asked).toEqual([{ id: 'a', reasons: ['deleted'] }])
    expect(t.store.entries.size).toBe(2)
  })

  it('never saves a document that may be damaged', async () => {
    const t = await openWorkspace({ autosaves: true })
    const a = await t.openStored('a')
    await t.damage()
    const attempts = t.store.attempts.length
    const u = user(t, 'stay')
    await expect(settle(a, u)).resolves.toBe('stay')
    expect(u.asked).toEqual([{ id: 'a', reasons: ['damaged'] }])
    expect(t.store.attempts).toHaveLength(attempts)
  })

  it('asks after 10 s without an answer, and again after waiting', async () => {
    const t = await openWorkspace({ autosaves: true })
    const a = await t.openStored('a')
    t.draw()
    t.store.hold()
    const u = user(t, 'again', 'discard')
    const settled = settle(a, u)
    await wait(ANSWER_LIMIT_MS)
    expect(u.asked).toHaveLength(1)
    await wait(ANSWER_LIMIT_MS)
    expect(await settled).toMatchObject({ key: 'unanswered' })
    expect(u.asked).toHaveLength(2)
    expect(t.store.attempts).toHaveLength(2)
  })

  it('asks anew without waiting when storage turns silent during the question', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    t.draw()
    t.store.hold()
    const u = user(t)
    const settled = settle(a, u)
    await wait(0)
    a.save().catch(() => {})
    await wait(ANSWER_LIMIT_MS)
    expect(u.asked.map(({ reasons }) => reasons)).toEqual([
      ['unsaved'],
      ['unanswered'],
    ])
    await t.store.releaseAll()
    await expect(settled).resolves.toBe('safe')
  })

  it('takes the question back when the answer arrives', async () => {
    const t = await openWorkspace({ autosaves: true })
    const a = await t.openStored('a')
    t.draw()
    t.store.hold()
    const u = user(t)
    const settled = settle(a, u)
    await wait(ANSWER_LIMIT_MS)
    expect(u.asked).toEqual([{ id: 'a', reasons: ['unanswered'] }])
    await t.store.releaseAll()
    await expect(settled).resolves.toBe('safe')
    expect(u.asked).toHaveLength(1)
  })

  it('asks again when the document changed while the user decided', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    t.draw()
    const u = user(
      t,
      async () => {
        t.draw(4)
        return 'discard'
      },
      'stay',
    )
    await expect(settle(a, u)).resolves.toBe('stay')
    expect(u.asked).toHaveLength(2)
  })

  it('waits for a copy that is being stored', async () => {
    const t = await openWorkspace()
    const a = await t.openStored('a')
    t.store.hold()
    const copy = a.saveAsCopy()
    await vi.waitFor(() => expect(t.store.held).toBe(1))
    const u = user(t)
    const settled = settle(a, u)
    await t.store.releaseAll()
    await copy
    await expect(settled).resolves.toBe('safe')
    expect(u.asked).toEqual([])
  })
})

describe('reloading', () => {
  const nothing = { count: () => 0, ended: async () => {} }
  async function three(autosaves = false) {
    const t = await openWorkspace()
    const documents = []
    for (const id of ['a', 'b', 'c']) {
      documents.push(await t.openStored(id))
      t.draw()
    }
    t.preferences.autosaves = autosaves
    return { t, documents }
  }
  const all = (
    t: WorkspaceSetup,
    { steps }: ReturnType<typeof user>,
    unfinished = nothing,
  ) => settleAll(() => t.workspace.documents.value, unfinished, steps)

  it('goes through all unsafe documents in tab order', async () => {
    const { t, documents } = await three()
    const u = user(t, 'discard', 'save', 'discard')
    await expect(all(t, u)).resolves.toBe(true)
    expect(u.asked.map(({ id }) => id)).toEqual(['a', 'b', 'c'])
    expect(documents.map(({ dirty }) => dirty)).toEqual([true, false, true])
    // Nothing is released before the page goes.
    expect(t.workspace.documents.value).toEqual(documents)
  })

  it('saves without questions with autosave', async () => {
    const { t, documents } = await three(true)
    const u = user(t)
    await expect(all(t, u)).resolves.toBe(true)
    expect(u.asked).toEqual([])
    expect(documents.some(({ dirty }) => dirty)).toBe(false)
  })

  it('asks again about a document that changed after its decision', async () => {
    const { t, documents } = await three()
    const u = user(
      t,
      'discard',
      async () => {
        documents[0].editor.updateMeta({ title: 'Later' })
        return 'discard'
      },
      'discard',
      'discard',
    )
    await expect(all(t, u)).resolves.toBe(true)
    expect(u.asked.map(({ id }) => id)).toEqual(['a', 'b', 'a', 'c'])
  })

  it.each([0, 1, 2])(
    'stops at question %i, and keeps saves that were confirmed',
    async (at) => {
      const { t, documents } = await three()
      const choices: LeaveChoice[] = ['save', 'save', 'save']
      choices[at] = 'stay'
      await expect(all(t, user(t, ...choices))).resolves.toBe(false)
      expect(documents.map(({ dirty }) => dirty)).toEqual([
        at === 0,
        at <= 1,
        true,
      ])
      // Every decision was dropped with it.
      const again = user(t, 'stay')
      await expect(all(t, again)).resolves.toBe(false)
      expect(again.asked).toHaveLength(1)
    },
  )

  it('does not reload any more after it was cancelled', async () => {
    const { t, documents } = await three()
    t.preferences.autosaves = true
    await documents[1].save()
    await documents[2].save()
    t.store.changeElsewhere('a')
    await expect(documents[0].save()).resolves.toBe('refused')
    t.workspace.activate(documents[1])
    t.draw()
    t.store.hold()
    // Gives up the first document, then cancels while the second one is saved.
    const u = user(t, 'discard')
    const settled = all(t, u)
    await wait(0)
    expect(t.store.held).toBe(1)
    u.cancel()
    await t.store.releaseAll()
    await expect(settled).resolves.toBe(false)
  })

  it('waits for writes of closed documents, then asks', async () => {
    const t = await openWorkspace()
    let count = 1
    const unfinished = {
      count: () => count,
      ended: () => new Promise<void>(() => {}),
    }
    const u = user(t, 'stay')
    const settled = all(t, u, unfinished)
    await wait(ANSWER_LIMIT_MS)
    await expect(settled).resolves.toBe(false)
    expect(u.asked).toEqual([{ id: null, reasons: ['unanswered'] }])
    count = 0
    await expect(all(t, u, unfinished)).resolves.toBe(true)
  })
})
