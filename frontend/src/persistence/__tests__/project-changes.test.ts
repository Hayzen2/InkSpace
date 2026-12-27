import { afterEach, expect, it, vi } from 'vitest'

const load = async () => {
  vi.resetModules()
  return import('../project-changes')
}
afterEach(() => vi.unstubAllGlobals())

it('tells other tabs only the id, and this tab nothing', async () => {
  const own = await load()
  const other = await load()
  const heardHere = vi.fn()
  own.onChangeElsewhere(heardHere)
  const heard = new Promise((resolve) => other.onChangeElsewhere(resolve))
  own.announceChange('a')
  expect(await heard).toBe('a')
  expect(heardHere).not.toHaveBeenCalled()
})

it('is silent in a browser without channels', async () => {
  vi.stubGlobal('BroadcastChannel', undefined)
  const changes = await load()
  changes.onChangeElsewhere(() => {})
  expect(() => changes.announceChange('a')).not.toThrow()
})
