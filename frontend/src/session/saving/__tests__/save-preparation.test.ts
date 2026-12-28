import { describe, expect, it } from 'vitest'
import { flushPromises } from '../../../editor/test-support/scheduling'
import { createSavePreparation } from '../save-preparation'

// Preparations that end when the test says so.
function preparing(limit?: number) {
  const places = createSavePreparation(limit)
  const running: string[] = []
  const ends = new Map<string, (error?: Error) => void>()
  const start = (name: string) =>
    places.run(
      () =>
        new Promise<string>((resolve, reject) => {
          running.push(name)
          ends.set(name, (error) => {
            running.splice(running.indexOf(name), 1)
            if (error) reject(error)
            else resolve(name)
          })
        }),
    )
  return {
    places,
    running,
    start,
    end: (n: string, e?: Error) => ends.get(n)!(e),
  }
}

describe('places for preparing a save', () => {
  it('are one by default, given in the order they were asked for', async () => {
    const t = preparing()
    const names = ['a', 'b', 'c']
    const done = names.map(t.start)
    for (const name of names) {
      expect(t.running).toEqual([name])
      t.end(name)
      await flushPromises()
    }
    await expect(Promise.all(done)).resolves.toEqual(names)
  })

  it('can be two', async () => {
    const t = preparing(2)
    const done = ['a', 'b', 'c', 'd'].map(t.start)
    expect(t.running).toEqual(['a', 'b'])
    t.end('b')
    await flushPromises()
    expect(t.running).toEqual(['a', 'c'])
    t.end('a')
    await flushPromises()
    expect(t.running).toEqual(['c', 'd'])
    t.end('c')
    t.end('d')
    await Promise.all(done)
  })

  it('come back after a failure, also one that is thrown at once', async () => {
    const t = preparing()
    const failed = expect(t.start('a')).rejects.toThrow('no worker')
    const next = t.start('b')
    t.end('a', new Error('no worker'))
    await failed
    await flushPromises()
    expect(t.running).toEqual(['b'])
    t.end('b')
    await next
    const thrown = t.places.run(() => {
      throw new Error('no canvas')
    })
    await expect(thrown).rejects.toThrow('no canvas')
    void t.start('c')
    expect(t.running).toEqual(['c'])
  })
})
