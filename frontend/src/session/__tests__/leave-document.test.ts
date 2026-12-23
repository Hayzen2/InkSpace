import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  leaveDocument,
  type LeaveChoice,
  type LeaveSituation,
} from '../leave-document'
import { ANSWER_LIMIT_MS } from '../storage-answer'
import {
  openSession,
  wait,
  type ProjectSession,
} from '../test-support/project-session'

beforeEach(
  () => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }),
)
afterEach(() => void vi.useRealTimers())

function leaving(s: ProjectSession, ...choices: LeaveChoice[]) {
  const asked: LeaveSituation[] = []
  const left = leaveDocument({
    save: s.save,
    unsaved: () => s.state.dirty,
    answered: () => s.queue.flush(s.state.binding.projectId),
    ask: (situation, answered) => {
      asked.push(situation)
      const choice = choices.shift()
      if (choice) return Promise.resolve(choice)
      return new Promise((resolve) =>
        answered.addEventListener('abort', () => resolve('retry')),
      )
    },
  })
  return { asked, left }
}

describe('leaving a document', () => {
  it('goes at once when nothing is unsaved', async () => {
    const s = await openSession()
    const { asked, left } = leaving(s)
    await expect(left).resolves.toBe(true)
    expect(asked).toEqual([])
    expect(s.store.attempts).toEqual([])
  })

  it('saves first, including a change made meanwhile', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const { asked, left } = leaving(s)
    s.changed()
    await s.store.releaseAll()
    await expect(left).resolves.toBe(true)
    expect(asked).toEqual([])
    expect(s.store.attempts).toHaveLength(2)
  })

  it.each<[LeaveChoice, boolean]>([
    ['leave', true],
    ['stay', false],
  ])('after a failed save, %s decides', async (choice, result) => {
    const s = await openSession()
    s.store.fail(new Error('Browser storage full.'))
    s.changed()
    const { asked, left } = leaving(s, choice)
    await expect(left).resolves.toBe(result)
    expect(asked).toEqual([{ kind: 'failed', reason: 'Browser storage full.' }])
    expect(s.state.dirty).toBe(true)
  })

  it('asks about a refused save and goes on once it is resolved', async () => {
    const s = await openSession()
    s.changed()
    await s.save()
    s.store.changeElsewhere('a')
    s.changed()
    const { asked, left } = leaving(s, 'retry', 'leave')
    await expect(left).resolves.toBe(true)
    expect(asked).toEqual([{ kind: 'refused' }, { kind: 'refused' }])
  })

  it('asks when the document may be damaged', async () => {
    const s = await openSession()
    await s.damage()
    s.changed()
    const { asked, left } = leaving(s, 'stay')
    await expect(left).resolves.toBe(false)
    expect(asked).toEqual([{ kind: 'damaged' }])
  })

  it('asks after 10 s without an answer, and again after waiting', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const { asked, left } = leaving(s, 'retry', 'leave')
    await wait(ANSWER_LIMIT_MS)
    expect(asked).toHaveLength(1)
    await wait(ANSWER_LIMIT_MS)
    await expect(left).resolves.toBe(true)
    expect(asked).toEqual([{ kind: 'unanswered' }, { kind: 'unanswered' }])
    expect(s.store.attempts).toHaveLength(1)
  })

  it('closes the question when the answer arrives', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const { asked, left } = leaving(s)
    await wait(ANSWER_LIMIT_MS)
    expect(asked).toEqual([{ kind: 'unanswered' }])
    await s.store.releaseAll()
    await expect(left).resolves.toBe(true)
    expect(asked).toHaveLength(1)
  })
})
