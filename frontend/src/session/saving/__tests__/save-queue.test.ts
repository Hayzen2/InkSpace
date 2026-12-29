import { describe, expect, it } from 'vitest'
import { createSaveQueue } from '../save-queue'

function gate() {
  let open!: () => void
  let fail!: (e: Error) => void
  const promise = new Promise<void>((resolve, reject) => {
    open = resolve
    fail = reject
  })
  return { promise, open, fail }
}

const tick = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

describe('save queue', () => {
  it('writes for one project run one at a time in order', async () => {
    const q = createSaveQueue()
    const log: string[] = []
    const first = gate()
    const a = q.enqueue({
      id: 'p',
      seq: q.nextSeq(),
      write: async () => {
        log.push('a start')
        await first.promise
        log.push('a end')
      },
    })
    const b = q.enqueue({
      id: 'p',
      seq: q.nextSeq(),
      write: async () => {
        log.push('b')
      },
    })
    await tick()
    expect(log).toEqual(['a start'])
    first.open()
    // The older write was already running, so it finishes; the newer one
    // follows it.
    await expect(a).resolves.toBe('written')
    await expect(b).resolves.toBe('written')
    expect(log).toEqual(['a start', 'a end', 'b'])
  })

  it('an older snapshot that reaches its turn after a newer one is skipped', async () => {
    const q = createSaveQueue()
    const written: number[] = []
    const first = gate()
    const runningSeq = q.nextSeq()
    const older = q.nextSeq()
    const newer = q.nextSeq()
    const running = q.enqueue({
      id: 'p',
      seq: runningSeq,
      write: () => first.promise,
    })
    void running
    // Captured later but enqueued earlier than the older snapshot.
    const n = q.enqueue({
      id: 'p',
      seq: newer,
      write: async () => void written.push(newer),
    })
    const o = q.enqueue({
      id: 'p',
      seq: older,
      write: async () => void written.push(older),
    })
    first.open()
    await expect(n).resolves.toBe('written')
    await expect(o).resolves.toBe('skipped')
    expect(written).toEqual([newer])
  })

  it('skips a waiting write when a newer one is queued behind it', async () => {
    const q = createSaveQueue()
    const written: string[] = []
    const first = gate()
    void q.enqueue({ id: 'p', seq: q.nextSeq(), write: () => first.promise })
    const b = q.enqueue({
      id: 'p',
      seq: q.nextSeq(),
      write: async () => void written.push('b'),
    })
    const c = q.enqueue({
      id: 'p',
      seq: q.nextSeq(),
      write: async () => void written.push('c'),
    })
    first.open()
    await expect(b).resolves.toBe('skipped')
    await expect(c).resolves.toBe('written')
    expect(written).toEqual(['c'])
  })

  it('a rejected write does not block later writes', async () => {
    const q = createSaveQueue()
    const first = gate()
    const a = q.enqueue({
      id: 'p',
      seq: q.nextSeq(),
      write: () => first.promise,
    })
    let ran = false
    const b = q.enqueue({
      id: 'p',
      seq: q.nextSeq(),
      write: async () => void (ran = true),
    })
    first.fail(new Error('quota'))
    await expect(a).rejects.toThrow('quota')
    await expect(b).resolves.toBe('written')
    expect(ran).toBe(true)
  })

  it('flush resolves after every queued write for that id', async () => {
    const q = createSaveQueue()
    const first = gate()
    const second = gate()
    void q.enqueue({ id: 'p', seq: q.nextSeq(), write: () => first.promise })
    void q
      .enqueue({ id: 'p', seq: q.nextSeq(), write: () => second.promise })
      .catch(() => {})
    let flushed = false
    void q.flush('p').then(() => (flushed = true))
    first.open()
    await tick()
    expect(flushed).toBe(false)
    second.fail(new Error('quota'))
    await tick()
    expect(flushed).toBe(true)
    await expect(q.flush('other')).resolves.toBeUndefined()
  })

  it('writes for different projects do not wait for each other', async () => {
    const q = createSaveQueue()
    const blocked = gate()
    void q.enqueue({ id: 'p', seq: q.nextSeq(), write: () => blocked.promise })
    let other = false
    await expect(
      q.enqueue({
        id: 'q',
        seq: q.nextSeq(),
        write: async () => void (other = true),
      }),
    ).resolves.toBe('written')
    expect(other).toBe(true)
    blocked.open()
  })

  it('sequence numbers only increase', () => {
    const q = createSaveQueue()
    const a = q.nextSeq()
    expect(q.nextSeq()).toBeGreaterThan(a)
  })

  it('another change takes its turn between saves and is never skipped', async () => {
    const q = createSaveQueue()
    const log: string[] = []
    const first = gate()
    const save = (name: string, held?: Promise<void>) =>
      q.enqueue({
        id: 'p',
        seq: q.nextSeq(),
        write: async () => {
          await held
          log.push(name)
        },
      })
    const running = save('save 1', first.promise)
    const rename = q.inTurn('p', async () => {
      log.push('rename')
      return 'done'
    })
    const last = save('save 2')
    await tick()
    expect(log).toEqual([])
    first.open()
    await expect(rename).resolves.toBe('done')
    await Promise.all([running, last])
    expect(log).toEqual(['save 1', 'rename', 'save 2'])
  })

  it('a failed change does not stop the next, and a silent one keeps its turn', async () => {
    const q = createSaveQueue()
    const log: string[] = []
    const failed = q.inTurn('p', () => Promise.reject(new Error('full')))
    await expect(failed).rejects.toThrow('full')
    const silent = gate()
    void q.inTurn('p', () => silent.promise)
    const next = q.inTurn('p', async () => void log.push('next'))
    await tick()
    expect(log).toEqual([])
    await q.inTurn('other', async () => void log.push('other'))
    expect(log).toEqual(['other'])
    silent.open()
    await next
    expect(log).toEqual(['other', 'next'])
  })
})
