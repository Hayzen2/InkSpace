import { describe, expect, it } from 'vitest'
import {
  anchoredBounds,
  changeText,
  lockedSize,
  sideChanges,
  UNDO_ENDS,
} from '../canvas-resize'

const canvas = { width: 100, height: 60 }
const PLACES = [0, 1, 2] as const

describe('anchoredBounds', () => {
  it('anchors all nine positions', () => {
    // Lost or gained at the left for start, centre and end, by the added pixels.
    const left = {
      1: [0, 0, 1],
      2: [0, 1, 2],
      3: [0, 1, 3],
      [-1]: [0, 0, -1],
      [-2]: [0, -1, -2],
      [-3]: [0, -1, -3],
    }
    for (const added of [1, 2, 3, -1, -2, -3] as const)
      for (const x of PLACES)
        for (const y of PLACES) {
          const next = { width: 100 + added, height: 60 - added }
          const bounds = anchoredBounds(canvas, next, { x, y })
          expect(bounds).toMatchObject(next)
          const changes = sideChanges(canvas, bounds)
          expect(changes.left).toBe(left[added][x])
          expect(changes.top).toBe(left[-added as typeof added][y])
          expect(changes.left + changes.right).toBe(added)
          expect(changes.top + changes.bottom).toBe(-added)
        }
  })

  it('growing and shrinking by the same amount cancel out', () => {
    for (let added = -7; added <= 7; added++)
      for (const x of PLACES) {
        const next = { width: 100 + added, height: 60 }
        const there = anchoredBounds(canvas, next, { x, y: 1 })
        const back = anchoredBounds(next, canvas, { x, y: 1 })
        expect(there.x + back.x).toBe(0)
      }
  })

  it('never gives a negative zero', () => {
    const bounds = anchoredBounds(canvas, canvas, { x: 2, y: 1 })
    expect(bounds).toEqual({ x: 0, y: 0, ...canvas })
    expect(sideChanges(canvas, bounds)).toEqual({
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
    })
  })
})

describe('lockedSize', () => {
  it('the locked ratio does not drift over 100 changes', () => {
    const ratio = { width: 1601, height: 997 }
    let size = ratio
    for (let i = 0; i < 100; i++)
      size =
        i % 2
          ? lockedSize(ratio, 'height', 1 + ((size.height * 7) % 500))
          : lockedSize(ratio, 'width', 1 + ((size.width * 13) % 900))
    expect(size).toEqual(lockedSize(ratio, 'height', size.height))
    expect(lockedSize(ratio, 'width', 1601)).toEqual(ratio)
    expect(lockedSize(ratio, 'height', 997)).toEqual(ratio)
  })

  it('the other side is at least 1', () => {
    expect(lockedSize({ width: 4096, height: 1 }, 'width', 10)).toEqual({
      width: 10,
      height: 1,
    })
    expect(lockedSize({ width: 1, height: 4096 }, 'height', 10)).toEqual({
      width: 1,
      height: 10,
    })
  })
})

it('says what each side gains and loses', () => {
  const none = { left: 0, top: 0, right: 0, bottom: 0 }
  expect(changeText(none)).toBe('The size stays as it is.')
  expect(changeText({ left: 160, top: 200, right: 160, bottom: 200 })).toBe(
    'Adds 160 px left and right, 200 px above and below.',
  )
  expect(changeText({ ...none, right: -80 })).toBe(
    `Removes 80 px on the right. ${UNDO_ENDS}`,
  )
  expect(changeText({ left: 1, top: -3, right: 2, bottom: -3 })).toBe(
    `Adds 1 px on the left, 2 px on the right. Removes 3 px above and below. ${UNDO_ENDS}`,
  )
})
