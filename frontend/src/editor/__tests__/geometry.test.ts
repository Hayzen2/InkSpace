import { describe, it, expect } from 'vitest'
import {
  previewSize,
  clientToDocument,
  clipRect,
  footprintBounds,
  isEmptyRect,
  unionRect,
} from '../geometry'

describe('footprintBounds', () => {
  it('pads by half the diameter plus two', () => {
    expect(footprintBounds({ x: 10, y: 10 }, { x: 20, y: 10 }, 14)).toEqual({
      x: 1,
      y: 1,
      width: 28,
      height: 18,
    })
  })

  it('returns integer rects for fractional points', () => {
    const r = footprintBounds({ x: 10.3, y: 4.7 }, { x: 2.2, y: 9.9 }, 5)
    for (const v of [r.x, r.y, r.width, r.height])
      expect(Number.isInteger(v)).toBe(true)
    // pad = max(2, ceil(2.5) + 2) = 5
    expect(r).toEqual({ x: -3, y: -1, width: 19, height: 16 })
  })

  it('never pads by less than two pixels', () => {
    expect(footprintBounds({ x: 5, y: 5 }, { x: 5, y: 5 }, 0)).toEqual({
      x: 3,
      y: 3,
      width: 4,
      height: 4,
    })
  })
})

describe('clipRect', () => {
  it('clips a footprint from outside that overlaps the edge to a non-empty rect', () => {
    const r = footprintBounds({ x: -5, y: 50 }, { x: -5, y: 50 }, 20)
    expect(clipRect(r, 100, 100)).toEqual({ x: 0, y: 38, width: 7, height: 24 })
  })

  it('returns null for a footprint wholly outside', () => {
    const r = footprintBounds({ x: -40, y: 50 }, { x: -30, y: 60 }, 10)
    expect(clipRect(r, 100, 100)).toBeNull()
    expect(clipRect({ x: 100, y: 0, width: 5, height: 5 }, 100, 100)).toBeNull()
  })

  it('clips a footprint on a one-pixel document to that pixel', () => {
    const r = footprintBounds({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, 1)
    expect(clipRect(r, 1, 1)).toEqual({ x: 0, y: 0, width: 1, height: 1 })
  })

  it('returns null for empty or invalid rects', () => {
    expect(clipRect({ x: 0, y: 0, width: 0, height: 4 }, 10, 10)).toBeNull()
    expect(clipRect({ x: NaN, y: 0, width: 4, height: 4 }, 10, 10)).toBeNull()
  })
})

describe('unionRect and isEmptyRect', () => {
  it('returns the other rect when one side is null', () => {
    const b = { x: 1, y: 2, width: 3, height: 4 }
    expect(unionRect(null, b)).toEqual(b)
  })

  it('returns the bounding rect of two rects', () => {
    expect(
      unionRect(
        { x: 0, y: 0, width: 2, height: 2 },
        { x: 5, y: 1, width: 1, height: 4 },
      ),
    ).toEqual({ x: 0, y: 0, width: 6, height: 5 })
  })

  it('treats zero or negative sizes as empty', () => {
    expect(isEmptyRect({ x: 0, y: 0, width: 0, height: 1 })).toBe(true)
    expect(isEmptyRect({ x: 0, y: 0, width: 1, height: -1 })).toBe(true)
    expect(isEmptyRect({ x: 0, y: 0, width: 1, height: 1 })).toBe(false)
  })
})

describe('clientToDocument', () => {
  const size = { width: 1280, height: 800 }

  it('maps zoomed and panned boxes', () => {
    const box = { left: 100, top: 50, width: 640, height: 400 }
    expect(clientToDocument({ x: 420, y: 250 }, box, size)).toEqual({
      x: 640,
      y: 400,
    })
  })

  it('returns points outside the document unchanged in scale', () => {
    const box = { left: 0, top: 0, width: 1280, height: 800 }
    expect(clientToDocument({ x: -10, y: 900 }, box, size)).toEqual({
      x: -10,
      y: 900,
    })
  })

  it('returns null for zero, negative or non-finite boxes', () => {
    for (const [width, height] of [
      [0, 400],
      [640, 0],
      [-640, 400],
      [Infinity, 400],
      [640, NaN],
    ])
      expect(
        clientToDocument(
          { x: 1, y: 1 },
          { left: 0, top: 0, width, height },
          size,
        ),
      ).toBeNull()
  })
})

describe('previewSize', () => {
  it.each([
    [800, 4000, 144, 720],
    [1280, 800, 360, 225],
    [800, 1600, 360, 720],
    [4096, 1, 360, 1],
    [1, 4096, 1, 720],
  ])('fits a %i x %i canvas evenly', (width, height, w, h) =>
    expect(previewSize({ width, height }, 360)).toEqual({
      width: w,
      height: h,
    }),
  )
})
