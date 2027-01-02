import { describe, expect, it } from 'vitest'
import type { Rect, Size } from '../../geometry'
import { seeded } from '../../test-support/seeded-random'
import {
  assertBounds,
  cutBytes,
  cutStrips,
  isSameCanvas,
  keptArea,
  movedArea,
  reversed,
} from '../canvas-bounds'

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
})
const size = (width: number, height: number): Size => ({ width, height })

// Every way in which a new canvas can overlap the present one, small enough to look at
// each pixel.
function randomChanges(count: number) {
  const random = seeded(7)
  const whole = (low: number, high: number) =>
    low + Math.floor(random() * (high - low + 1))
  return Array.from({ length: count }, () => {
    const canvas = size(whole(1, 9), whole(1, 9))
    const width = whole(1, 12)
    const height = whole(1, 12)
    return {
      canvas,
      bounds: rect(
        whole(1 - width, canvas.width - 1),
        whole(1 - height, canvas.height - 1),
        width,
        height,
      ),
    }
  })
}
const covers = (area: Rect, x: number, y: number) =>
  x >= area.x &&
  x < area.x + area.width &&
  y >= area.y &&
  y < area.y + area.height

describe('canvas bounds', () => {
  it('strips and kept area cover the canvas exactly once', () => {
    for (const { canvas, bounds } of randomChanges(120)) {
      const strips = cutStrips(canvas, bounds)
      const kept = keptArea(canvas, bounds)
      expect(strips.length).toBeLessThanOrEqual(4)
      for (let y = -2; y < canvas.height + 2; y++)
        for (let x = -2; x < canvas.width + 2; x++) {
          const inside = covers(rect(0, 0, canvas.width, canvas.height), x, y)
          const parts = [kept, ...strips].filter((area) => covers(area, x, y))
          expect(parts).toHaveLength(inside ? 1 : 0)
          if (inside) expect(parts[0] === kept).toBe(covers(bounds, x, y))
        }
    }
  })

  it('the reverse of the reverse is the same', () => {
    for (const { canvas, bounds } of randomChanges(100)) {
      const back = reversed(canvas, bounds)
      expect([back.width, back.height]).toEqual([canvas.width, canvas.height])
      expect(reversed(bounds, back)).toEqual(bounds)
    }
    // 0 and not -0, which would be a different value in a comparison.
    expect(reversed(size(5, 5), rect(0, 0, 3, 3))).toStrictEqual(
      rect(0, 0, 5, 5),
    )
  })

  it('refuses fractions, 0, 4097 and areas beside the canvas', () => {
    const canvas = size(100, 80)
    const tooLarge = 'Canvas dimensions exceed the supported limit'
    const beside = 'The new canvas must overlap the artwork'
    for (const bounds of [
      rect(0.5, 0, 10, 10),
      rect(0, NaN, 10, 10),
      rect(0, 0, 10.5, 10),
      rect(0, 0, 0, 10),
      rect(0, 0, 10, -4),
      rect(0, 0, 4097, 10),
      rect(0, 0, 10, Infinity),
    ])
      expect(() => assertBounds(canvas, bounds)).toThrow(tooLarge)
    for (const bounds of [
      rect(100, 0, 10, 10),
      rect(-10, 0, 10, 10),
      rect(0, 80, 10, 10),
      rect(0, -10, 10, 10),
    ])
      expect(() => assertBounds(canvas, bounds)).toThrow(beside)
    for (const bounds of [
      rect(99, 79, 10, 10),
      rect(-9, -9, 10, 10),
      rect(-1000, -1000, 4096, 4096),
      rect(50, 40, 1, 1),
    ])
      expect(() => assertBounds(canvas, bounds)).not.toThrow()
  })

  it('knows when nothing changes', () => {
    const canvas = size(100, 80)
    expect(isSameCanvas(canvas, rect(0, 0, 100, 80))).toBe(true)
    expect(isSameCanvas(canvas, rect(1, 0, 100, 80))).toBe(false)
    expect(isSameCanvas(canvas, rect(0, 0, 100, 81))).toBe(false)
  })

  it('keeps nothing when only growing', () => {
    expect(cutStrips(size(100, 80), rect(-10, -5, 200, 100))).toEqual([])
    expect(
      cutBytes(
        [{ painted: rect(0, 0, 100, 80) }],
        size(100, 80),
        rect(-10, -5, 200, 100),
      ),
    ).toBe(0)
  })

  it('moves a painted area with the artwork and cuts it at the new edge', () => {
    const canvas = size(100, 80)
    const bounds = rect(20, -10, 50, 60)
    expect(movedArea(rect(30, 10, 10, 10), canvas, bounds)).toEqual(
      rect(10, 20, 10, 10),
    )
    expect(movedArea(rect(0, 0, 100, 80), canvas, bounds)).toEqual(
      rect(0, 10, 50, 50),
    )
    expect(movedArea(rect(0, 0, 20, 80), canvas, bounds)).toBeNull()
    expect(movedArea(null, canvas, bounds)).toBeNull()
  })

  it('counts only painted pixels that are cut', () => {
    const canvas = size(10, 10)
    const bounds = rect(2, 3, 5, 4)
    expect(cutBytes([{ painted: null }], canvas, bounds)).toBe(0)
    expect(cutBytes([{ painted: rect(3, 4, 2, 2) }], canvas, bounds)).toBe(0)
    expect(cutBytes([{ painted: rect(0, 0, 10, 10) }], canvas, bounds)).toBe(
      4 * (100 - 20),
    )
    expect(
      cutBytes(
        [{ painted: rect(0, 0, 3, 4) }, { painted: rect(9, 9, 1, 1) }],
        canvas,
        bounds,
      ),
    ).toBe(4 * (12 - 1 + 1))
  })
})
