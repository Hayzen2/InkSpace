import { expect, it } from 'vitest'
import { arrowShare } from '../arrow-pan'

const key = (key: string, held: object = {}) =>
  arrowShare({
    key,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...held,
  })

it('arrow keys move by a tenth, and with Shift by a half', () => {
  expect(key('ArrowRight')).toEqual({ x: 0.1, y: 0 })
  expect(key('ArrowUp')).toEqual({ x: 0, y: -0.1 })
  expect(key('ArrowLeft', { shiftKey: true })).toEqual({ x: -0.5, y: 0 })
})

it('other keys and combinations are left alone', () => {
  expect(key('a')).toBeNull()
  for (const held of ['ctrlKey', 'metaKey', 'altKey'])
    expect(key('ArrowLeft', { [held]: true })).toBeNull()
})
