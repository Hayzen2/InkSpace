import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createProjectChanges,
  type ChangeRequest,
  type ChangeState,
} from '../project-change'
import { createProjectNews } from '../project-news'

const LIMIT = 10_000
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

// An answer the test gives by hand.
function held<T>() {
  let answer!: (value: T) => void
  let fail!: (error: Error) => void
  const promise = new Promise<T>((resolve, reject) => {
    answer = resolve
    fail = reject
  })
  return { promise, answer, fail }
}

let flush: ReturnType<typeof held<void>>
let move: ReturnType<typeof held<null>>
let check: ReturnType<typeof held<{ next: string } | { result: string }>>
let prepare: ReturnType<typeof held<string>>
let store: ReturnType<typeof held<string>>
let states: ChangeState[]
let changes: ReturnType<typeof createProjectChanges>
const moveEarlier = vi.fn()
const steps = {
  check: vi.fn(),
  prepare: vi.fn(),
  store: vi.fn(),
}
const late = vi.fn()
const moved = vi.fn()
const endTurn = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  flush = held()
  move = held()
  check = held()
  prepare = held()
  store = held()
  states = []
  moveEarlier.mockReset().mockImplementation(() => move.promise)
  steps.check.mockReset().mockImplementation(() => check.promise)
  steps.prepare.mockReset().mockImplementation(() => prepare.promise)
  steps.store.mockReset().mockImplementation(() => store.promise)
  late.mockReset()
  moved.mockReset()
  endTurn.mockReset()
  changes = createProjectChanges({
    news: createProjectNews(),
    takeTurn: () => flush.promise.then(() => endTurn),
    moveEarlier,
    moved,
  })
})
afterEach(() => vi.useRealTimers())

const request = (
  over: Partial<ChangeRequest<string, string, string>> = {},
): ChangeRequest<string, string, string> => ({
  id: 'a',
  title: '“Study”',
  earlier: false,
  done: 'renamed',
  steps,
  onState: (state) => states.push(state),
  late,
  ...over,
})
function run(over?: Partial<ChangeRequest<string, string, string>>) {
  const change = changes.start(request(over))
  const outcome = vi.fn()
  change.done.then(outcome, outcome)
  const said = () => (outcome.mock.calls[0]?.[0] as Error)?.message
  return { change, outcome, said }
}
async function toStoring() {
  flush.answer()
  check.answer({ next: 'checked' })
  prepare.answer('ready')
  await wait()
}

describe('the steps', () => {
  it('follow each other and hand on their results', async () => {
    const { outcome } = run()
    expect(states).toEqual(['checking'])
    expect(steps.check).not.toHaveBeenCalled()
    flush.answer()
    await wait()
    expect(steps.check).toHaveBeenCalledWith(undefined)
    check.answer({ next: 'checked' })
    await wait()
    expect(steps.prepare).toHaveBeenCalledWith('checked', expect.any(Function))
    expect(steps.store).not.toHaveBeenCalled()
    prepare.answer('ready')
    await wait()
    expect(steps.store).toHaveBeenCalledWith('ready')
    expect(outcome).not.toHaveBeenCalled()
    store.answer('stored')
    await wait()
    expect(outcome).toHaveBeenCalledWith({
      kind: 'done',
      result: 'stored',
      mark: expect.any(Number),
    })
    expect(states).toEqual(['checking', 'preparing', 'storing'])
    expect(moveEarlier).not.toHaveBeenCalled()
  })

  it('leave out preparing when there is none', async () => {
    run({ steps: { check: steps.check, store: steps.store } })
    flush.answer()
    check.answer({ next: 'checked' })
    await wait()
    expect(steps.store).toHaveBeenCalledWith('checked')
    expect(states).toEqual(['checking', 'storing'])
  })

  it('end after a check that finds nothing to store', async () => {
    const { outcome } = run()
    flush.answer()
    check.answer({ result: 'refused' })
    await wait()
    expect(outcome.mock.calls[0][0]).toMatchObject({
      kind: 'done',
      result: 'refused',
    })
    expect(steps.store).not.toHaveBeenCalled()
  })

  it('end with the failure of any of them', async () => {
    const { said } = run()
    flush.answer()
    check.answer({ next: 'checked' })
    prepare.fail(new Error('Damaged'))
    await wait()
    expect(said()).toBe('Damaged')
    expect(steps.store).not.toHaveBeenCalled()
    expect(changes.isLocked('a')).toBe(false)
  })
})

describe('an earlier save without an answer', () => {
  it('ends the action with a message about that save', async () => {
    const { said } = run()
    await wait(LIMIT)
    expect(said()).toBe(
      'Your browser has not confirmed the last save of this project yet. It was not renamed.',
    )
    flush.answer()
    await wait(LIMIT)
    expect(steps.check).not.toHaveBeenCalled()
    expect(changes.isLocked('a')).toBe(false)
  })
})

describe('a check without an answer', () => {
  it('says that nothing was done, and goes no further later', async () => {
    const { said } = run()
    flush.answer()
    await wait(LIMIT)
    expect(said()).toContain('nothing was done')
    check.answer({ next: 'checked' })
    await wait(LIMIT)
    expect(steps.prepare).not.toHaveBeenCalled()
    expect(steps.store).not.toHaveBeenCalled()
    expect(changes.isLocked('a')).toBe(false)
  })
})

describe('preparing', () => {
  it('has no limit', async () => {
    const { outcome } = run()
    flush.answer()
    check.answer({ next: 'checked' })
    await wait(LIMIT * 6)
    expect(outcome).not.toHaveBeenCalled()
    prepare.answer('ready')
    await wait()
    expect(steps.store).toHaveBeenCalledOnce()
  })

  it('can tell whether it is still wanted', async () => {
    const { change } = run()
    flush.answer()
    check.answer({ next: 'checked' })
    await wait()
    const current = steps.prepare.mock.calls[0][1] as () => boolean
    expect(current()).toBe(true)
    change.cancel()
    expect(current()).toBe(false)
  })
})

describe('cancelling', () => {
  const before: [string, () => void, () => void][] = [
    ['an earlier save', () => {}, () => flush.answer()],
    [
      'the check',
      () => flush.answer(),
      () => check.answer({ next: 'checked' }),
    ],
    [
      'preparing',
      () => {
        flush.answer()
        check.answer({ next: 'checked' })
      },
      () => prepare.answer('ready'),
    ],
  ]
  it.each(before)(
    'during %s stores nothing, also later',
    async (_n, reach, goOn) => {
      const { change, outcome } = run()
      reach()
      await wait()
      expect(change.cancel()).toBe(true)
      await wait()
      expect(outcome).toHaveBeenCalledWith({ kind: 'cancelled' })
      goOn()
      check.answer({ next: 'checked' })
      prepare.answer('ready')
      await wait(LIMIT * 2)
      expect(steps.store).not.toHaveBeenCalled()
      expect(outcome).toHaveBeenCalledOnce()
      expect(changes.isLocked('a')).toBe(false)
    },
  )

  it('comes too late once storing has started', async () => {
    const { change, outcome } = run()
    await toStoring()
    expect(change.cancel()).toBe(false)
    store.answer('stored')
    await wait()
    expect(outcome.mock.calls[0][0]).toMatchObject({ kind: 'done' })
    expect(change.cancel()).toBe(false)
  })
})

describe('a project of an earlier version', () => {
  const entry = { id: 'a', revision: 'r', title: 'Study', updatedAt: 1 }

  it('is moved first, and the check gets the result', async () => {
    run({ earlier: true })
    flush.answer()
    await wait()
    expect(states).toEqual(['checking', 'moving'])
    expect(steps.check).not.toHaveBeenCalled()
    move.answer(entry as never)
    await wait()
    expect(moved).toHaveBeenCalledWith('a', entry, expect.any(Number))
    expect(steps.check).toHaveBeenCalledWith(entry)
    expect(states).toEqual(['checking', 'moving', 'checking'])
    expect(changes.isLocked('a')).toBe(false)
  })

  it('ends the action when the move fails', async () => {
    const { said } = run({ earlier: true })
    flush.answer()
    move.fail(new Error('Full'))
    await wait()
    expect(said()).toBe('Full')
    expect(steps.check).not.toHaveBeenCalled()
    expect(changes.isLocked('a')).toBe(false)
  })

  it('is locked while the move is silent, and the action never follows', async () => {
    const { said } = run({ earlier: true })
    flush.answer()
    await wait(LIMIT)
    expect(said()).toBe(
      'Your browser has not confirmed yet that “Study” was moved to the current library. It was not renamed.',
    )
    expect(changes.isLocked('a')).toBe(true)
    move.answer(entry as never)
    await wait(LIMIT)
    expect(changes.isLocked('a')).toBe(false)
    expect(moved).toHaveBeenCalledOnce()
    expect(steps.check).not.toHaveBeenCalled()
    expect(late.mock.calls).toEqual([[{ kind: 'moved' }]])
  })

  it('reports a move that fails late, once', async () => {
    run({ earlier: true })
    flush.answer()
    await wait(LIMIT)
    move.fail(new Error('Full'))
    await wait(LIMIT)
    expect(late.mock.calls).toEqual([
      [{ kind: 'failed', error: new Error('Full') }],
    ])
    expect(moved).not.toHaveBeenCalled()
  })

  it('is locked after a cancelled move until its answer', async () => {
    const { change } = run({ earlier: true })
    flush.answer()
    await wait()
    expect(change.cancel()).toBe(true)
    await wait()
    expect(changes.isLocked('a')).toBe(true)
    move.fail(new Error('Full'))
    await wait()
    expect(changes.isLocked('a')).toBe(false)
    expect(moved).not.toHaveBeenCalled()
    expect(late).not.toHaveBeenCalled()
    expect(steps.check).not.toHaveBeenCalled()
  })
})

describe('storing without an answer', () => {
  it('is an unknown result that locks this project only', async () => {
    const { said } = run()
    await toStoring()
    await wait(LIMIT)
    expect(said()).toBe(
      'Your browser’s storage is not responding. Inkspace does not know yet whether “Study” was renamed.',
    )
    const again = run()
    await wait()
    expect(again.said()).toBe(
      'Inkspace is still waiting for the result of your last change to this project.',
    )
    expect(steps.store).toHaveBeenCalledOnce()
    run({ id: 'b' })
    await wait()
    expect(steps.store).toHaveBeenCalledTimes(2)
  })

  it.each([
    [
      'success',
      () => store.answer('stored'),
      { kind: 'done', result: 'stored' },
    ],
    [
      'failure',
      () => store.fail(new Error('Full')),
      { kind: 'failed', error: new Error('Full') },
    ],
  ])('ends the lock and reports a late %s once', async (_name, end, report) => {
    run()
    await toStoring()
    await wait(LIMIT)
    end()
    await wait(LIMIT)
    expect(changes.isLocked('a')).toBe(false)
    expect(late.mock.calls).toEqual([[report]])
    expect(steps.store).toHaveBeenCalledOnce()
  })
})

describe('the turn among the saves of the project', () => {
  it('lasts until the write has its answer, also when the user no longer waits', async () => {
    const { said } = run()
    await toStoring()
    await wait(LIMIT)
    expect(said()).toContain('does not know yet')
    expect(endTurn).not.toHaveBeenCalled()
    store.answer('stored')
    await wait()
    expect(endTurn).toHaveBeenCalledOnce()
  })

  it('ends with a change that stored nothing', async () => {
    run()
    flush.answer()
    check.answer({ result: 'refused' })
    await wait()
    expect(endTurn).toHaveBeenCalledOnce()
  })

  it('is given back when it comes after the change was cancelled', async () => {
    const { change } = run()
    change.cancel()
    await wait()
    flush.answer()
    await wait()
    expect(steps.check).not.toHaveBeenCalled()
    expect(endTurn).toHaveBeenCalledOnce()
  })
})
