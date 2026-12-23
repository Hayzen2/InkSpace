import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_LIMIT_MS } from '../storage-answer'
import { openSession, wait } from '../test-support/project-session'

beforeEach(
  () => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }),
)
afterEach(() => void vi.useRealTimers())

describe('queued saves', () => {
  it('a second save builds on the revision the first one stored', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const first = s.save()
    s.changed()
    const second = s.save()
    await s.store.releaseAll()
    await expect(first).resolves.toBe('written')
    await expect(second).resolves.toBe('written')
    expect(s.store.attempts).toHaveLength(2)
    expect(s.state.binding.seen?.revision).toBe('r2')
    expect(s.state.dirty).toBe(false)
  })

  it('a refusal drops every save still waiting, for good', async () => {
    const s = await openSession()
    s.changed()
    await s.save()
    s.store.changeElsewhere('a')
    s.store.hold()
    s.changed()
    const running = s.save()
    s.changed()
    const waiting = s.save()
    await s.store.releaseAll()
    await expect(running).resolves.toBe('refused')
    await expect(waiting).resolves.toBe('refused')
    s.changed()
    await expect(s.save()).resolves.toBe('refused')
    expect(s.store.attempts).toHaveLength(2)
    expect(s.store.entries.get('a')?.title).toBe('Elsewhere')
    expect(s.state.binding.current?.title).toBe('Elsewhere')
    expect(s.state.dirty).toBe(true)
  })

  it('opening the project again revives none of them', async () => {
    const s = await openSession()
    s.changed()
    await s.save()
    s.store.changeElsewhere('a')
    s.store.hold()
    s.changed()
    const running = s.save()
    s.changed()
    const waiting = s.save()
    await s.openAnother('a', { id: 'a', revision: 'elsewhere' })
    await s.store.releaseAll()
    await expect(running).resolves.toBe('refused')
    await expect(waiting).resolves.toBe('refused')
    expect(s.store.entries.get('a')?.revision).toBe('elsewhere')
    expect(s.state.binding.refused).toBe(false)
    s.changed()
    await expect(s.save()).resolves.toBe('written')
  })

  it('a save that waited while its document closed cannot replace a newer revision', async () => {
    const s = await openSession()
    s.changed()
    await s.save()
    s.store.hold()
    s.changed()
    const late = s.save()
    await s.openAnother('b')
    s.store.changeElsewhere('a')
    await s.store.releaseAll()
    await expect(late).resolves.toBe('refused')
    expect(s.store.entries.get('a')?.revision).toBe('elsewhere')
    expect(s.state.binding.refused).toBe(false)
  })

  it('a deleted project does not come back', async () => {
    const s = await openSession()
    s.changed()
    await s.save()
    s.store.entries.delete('a')
    s.changed()
    await expect(s.save()).resolves.toBe('refused')
    expect(s.store.entries.size).toBe(0)
    expect(s.state.binding.current).toBeNull()
  })

  it('an abandoned document starts no save', async () => {
    const s = await openSession()
    s.changed()
    s.state.binding.open = false
    await expect(s.save()).resolves.toBe('clean')
    expect(s.store.attempts).toEqual([])
  })
})

describe('possible damage', () => {
  it('stops new saves but lets a captured snapshot finish, still unsaved', async () => {
    const s = await openSession()
    s.store.hold()
    s.draw()
    const captured = s.save()
    s.draw()
    const waiting = s.save()
    await s.damage()
    expect(s.engine.integrity()).toBe('suspect')
    await expect(s.save()).resolves.toBe('paused')
    await s.store.releaseAll()
    await expect(captured).resolves.toBe('written')
    await expect(waiting).resolves.toBe('written')
    expect(s.store.attempts).toHaveLength(2)
    expect(s.state.dirty).toBe(true)
    expect(s.statuses).not.toContain('Saved locally')
  })
})

describe('storage that does not answer', () => {
  it('starts no second write and saves newer changes once', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const silent = s.save()
    s.changed()
    const waiting = s.save()
    await wait(ANSWER_LIMIT_MS - 1)
    expect(s.state.binding.unanswered).toBe(false)
    await wait(1)
    expect(s.state.binding.unanswered).toBe(true)
    for (let i = 0; i < 3; i++) {
      s.changed()
      await expect(s.save()).resolves.toBe('unanswered')
    }
    expect(s.store.attempts).toHaveLength(1)
    await s.store.releaseAll()
    await expect(silent).resolves.toBe('written')
    await waiting
    await wait(0)
    expect(s.store.attempts).toHaveLength(2)
    expect(s.state.binding.unanswered).toBe(false)
    expect(s.state.dirty).toBe(false)
  })

  it('does not try again by itself when the late answer is a failure', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const silent = s.save()
    const failed = expect(silent).rejects.toThrow('full')
    await wait(ANSWER_LIMIT_MS)
    await expect(s.save()).resolves.toBe('unanswered')
    s.store.fail(new Error('full'))
    await s.store.releaseAll()
    await failed
    await wait(0)
    expect(s.store.attempts).toHaveLength(1)
    expect(s.state.dirty).toBe(true)
  })

  it('a late answer does not touch the next document', async () => {
    const s = await openSession()
    s.store.hold()
    s.changed()
    const silent = s.save()
    s.changed()
    await wait(ANSWER_LIMIT_MS)
    await s.save()
    await s.openAnother('b')
    s.changed()
    const statuses = s.statuses.length
    await s.store.releaseAll()
    await silent
    await wait(0)
    expect(s.store.attempts.map((c) => c.id)).toEqual(['a'])
    expect(s.state.dirty).toBe(true)
    expect(s.state.binding.seen).toBeNull()
    expect(s.statuses).toHaveLength(statuses)
  })
})
