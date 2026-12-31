import { describe, expect, it } from 'vitest'
import type { Point, Rect, Size } from '../../../../editor/geometry'
import type { Matrix } from '../../../../editor/viewport/view-transform'
import { seeded } from '../../../../editor/test-support/seeded-random'
import {
  arrowStep,
  dragHandle,
  handlesOf,
  moveFrame,
  resizeCursor,
  targetAt,
  typedFrame,
  type Corners,
  type Handle,
} from '../crop-frame'

const HANDLES: Handle[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']
const canvas = { width: 400, height: 300 }
const start = { x: 100, y: 80, width: 120, height: 90 }

function expectInside(frame: Rect, { width, height }: Size) {
  expect(Object.values(frame).every(Number.isInteger)).toBe(true)
  expect(frame.x).toBeGreaterThanOrEqual(0)
  expect(frame.y).toBeGreaterThanOrEqual(0)
  expect(frame.width).toBeGreaterThanOrEqual(1)
  expect(frame.height).toBeGreaterThanOrEqual(1)
  expect(frame.x + frame.width).toBeLessThanOrEqual(width)
  expect(frame.y + frame.height).toBeLessThanOrEqual(height)
}
// The side that follows is rounded, and at least one pixel.
function expectRatio({ width, height }: Size, ratio: Size) {
  const half = 0.5 + 1e-9
  const r = ratio.width / ratio.height
  const close =
    Math.abs(height - width / r) <= half || Math.abs(width - height * r) <= half
  expect(close || width === 1 || height === 1).toBe(true)
}

describe('changing the frame', () => {
  it('edges stay whole, inside and at least 1 px apart', () => {
    const random = seeded(7)
    const whole = (low: number, high: number) =>
      low + Math.floor(random() * (high - low + 1))
    for (let i = 0; i < 2000; i++) {
      const size = { width: whole(1, 300), height: whole(1, 300) }
      const width = whole(1, size.width)
      const height = whole(1, size.height)
      const frame = {
        x: whole(0, size.width - width),
        y: whole(0, size.height - height),
        width,
        height,
      }
      const ratio =
        random() < 0.5 ? null : { width: whole(1, 40), height: whole(1, 40) }
      const to = { x: random() * 500 - 100, y: random() * 500 - 100 }
      const handle = HANDLES[whole(0, 7)]
      const next = dragHandle(frame, handle, to, size, ratio)
      expectInside(next, size)
      if (ratio) expectRatio(next, ratio)
      expectInside(moveFrame(frame, to, size), size)
      const field = (['x', 'y', 'width', 'height'] as const)[whole(0, 3)]
      expectInside(typedFrame(frame, field, to.x, size, ratio), size)
    }
  })

  it('each handle moves its own sides only', () => {
    const to = { x: 150.4, y: 120.6 }
    const sides = ({ x, y, width, height }: Rect) => [
      x,
      y,
      x + width,
      y + height,
    ]
    const moved: Record<Handle, number[]> = {
      n: [100, 121, 220, 170],
      ne: [100, 121, 150, 170],
      e: [100, 80, 150, 170],
      se: [100, 80, 150, 121],
      s: [100, 80, 220, 121],
      sw: [150, 80, 220, 121],
      w: [150, 80, 220, 170],
      nw: [150, 121, 220, 170],
    }
    for (const handle of HANDLES)
      expect(sides(dragHandle(start, handle, to, canvas, null))).toEqual(
        moved[handle],
      )
  })

  it('a handle dragged past the other side stops', () => {
    const drag = (handle: Handle, to: Point) =>
      dragHandle(start, handle, to, canvas, null)
    expect(drag('e', { x: 0, y: 0 })).toEqual({ ...start, width: 1 })
    expect(drag('w', { x: 399, y: 0 })).toEqual({ ...start, x: 219, width: 1 })
    expect(drag('nw', { x: 399, y: 299 })).toEqual({
      x: 219,
      y: 169,
      width: 1,
      height: 1,
    })
    expect(dragHandle(start, 'se', { x: 0, y: 0 }, canvas, start)).toEqual({
      ...start,
      width: 1,
      height: 1,
    })
  })

  it('moving stops at the edge without changing the size', () => {
    expect(moveFrame(start, { x: -500, y: 10.4 }, canvas)).toEqual({
      ...start,
      x: 0,
      y: 90,
    })
    expect(moveFrame(start, { x: 500, y: 500 }, canvas)).toEqual({
      ...start,
      x: 280,
      y: 210,
    })
  })

  it('with the lock, corners keep the opposite corner and sides grow evenly from the middle', () => {
    const ratio = { width: 4, height: 3 }
    const drag = (handle: Handle, x: number, y: number, from: Rect = start) =>
      dragHandle(from, handle, { x, y }, canvas, ratio)
    // The larger of the two wishes counts.
    expect(drag('se', 260, 80)).toEqual({ ...start, width: 160, height: 120 })
    expect(drag('se', 100, 200)).toEqual({ ...start, width: 160, height: 120 })
    expect(drag('nw', 60, 170)).toEqual({
      x: 60,
      y: 50,
      width: 160,
      height: 120,
    })
    // Up to the edge of the canvas that comes first.
    expect(drag('ne', 400, 0)).toEqual({
      x: 100,
      y: 0,
      width: 227,
      height: 170,
    })
    // The middle of the other side stays.
    expect(drag('e', 180, 0)).toEqual({ x: 100, y: 95, width: 80, height: 60 })
    expect(drag('n', 0, 50)).toEqual({ x: 80, y: 50, width: 160, height: 120 })
    // Half a pixel goes to the bottom: 125 is the middle, with 2 and 3 px beside it.
    expect(drag('w', 213, 0)).toEqual({ x: 213, y: 123, width: 7, height: 5 })
    // A side frame at the top can only grow to the nearer edge.
    const top = { x: 0, y: 0, width: 40, height: 30 }
    expect(drag('e', 390, 0, top)).toEqual(top)
    expect(drag('w', 219.6, 0)).toEqual({ x: 219, y: 125, width: 1, height: 1 })
  })

  it('the locked ratio does not drift over 100 changes', () => {
    const large = { width: 4096, height: 4096 }
    for (const ratio of [
      { width: 3, height: 2 },
      { width: 1601, height: 997 },
      { width: 4096, height: 1 },
    ]) {
      const random = seeded(3)
      let frame: Rect = { x: 0, y: 0, width: 1500, height: 1 }
      frame = typedFrame(frame, 'width', 1500, large, ratio)
      for (let i = 0; i < 100; i++) {
        const to = { x: 1 + random() * 3000, y: 1 + random() * 1500 }
        const next = dragHandle(frame, 'se', to, large, ratio)
        expectRatio(next, ratio)
        // The same change from any other frame gives the same size.
        const other = { x: 0, y: 0, width: 7, height: 9 }
        expect(dragHandle(other, 'se', to, large, ratio)).toEqual(next)
        frame = next
      }
    }
    const small = { x: 0, y: 0, width: 100, height: 67 }
    const ratio = { width: 3, height: 2 }
    expect(typedFrame(small, 'width', 300, large, ratio).height).toBe(200)
  })

  it('a typed position moves and a typed size keeps the top left corner', () => {
    expect(typedFrame(start, 'x', 390, canvas, null)).toEqual({
      ...start,
      x: 280,
    })
    expect(typedFrame(start, 'y', -5, canvas, null)).toEqual({ ...start, y: 0 })
    expect(typedFrame(start, 'height', 1000, canvas, null)).toEqual({
      ...start,
      height: 220,
    })
    const ratio = { width: 4, height: 3 }
    expect(typedFrame(start, 'height', 1000, canvas, ratio)).toEqual({
      ...start,
      width: 293,
      height: 220,
    })
  })
})

describe('taking hold of the frame', () => {
  // A frame of this size on the screen, turned and mirrored around the origin.
  function corners(size: Size, degrees = 0, mirrored = false): Corners {
    const angle = (degrees * Math.PI) / 180
    const [x, y] = [size.width / 2, size.height / 2]
    const place = (px: number, py: number): Point => {
      const across = mirrored ? -px : px
      return {
        x: across * Math.cos(angle) - py * Math.sin(angle),
        y: across * Math.sin(angle) + py * Math.cos(angle),
      }
    }
    return [place(-x, -y), place(x, -y), place(x, y), place(-x, y)]
  }
  const VIEWS = [
    [0, false],
    [30, false],
    [45, true],
    [180, false],
    [-105, true],
  ] as const

  it('has handles at the sides only where there is room', () => {
    const names = (width: number, height: number) =>
      handlesOf(corners({ width, height }))
        .map(({ handle }) => handle)
        .sort()
        .join()
    expect(names(131, 131)).toBe('ne,nw,se,sw')
    expect(names(132, 131)).toBe('n,ne,nw,s,se,sw')
    expect(names(131, 132)).toBe('e,ne,nw,se,sw,w')
    expect(names(600, 600).split(',')).toHaveLength(8)
  })

  it('every point around a frame has one target', () => {
    for (const width of [0.05, 40, 87, 88, 131, 132, 600])
      for (const height of [0.05, 40, 88, 132, 600])
        for (const [degrees, mirrored] of VIEWS) {
          const frame = corners({ width, height }, degrees, mirrored)
          const handles = handlesOf(frame)
          const small = Math.min(width, height) < 88
          for (const [pointer, reach] of [
            ['touch', 22],
            ['mouse', 12],
            ['pen', 12],
          ] as const) {
            for (const { handle, at } of handles) {
              expect(targetAt(frame, at, pointer)).toBe(handle)
              // Nearly the whole reach belongs to it, since handles never overlap. In a
              // small frame, the middle takes what is nearer to it.
              const part = reach * (small ? 0.3 : 0.69)
              const near = { x: at.x + part, y: at.y - part }
              expect(targetAt(frame, near, pointer)).toBe(handle)
            }
            expect(targetAt(frame, { x: 0, y: 0 }, pointer)).toBe('move')
            if (small) {
              const near = { x: reach * 0.3, y: reach * 0.3 }
              expect(targetAt(frame, near, pointer)).toBe('move')
            }
            const far = Math.hypot(width, height) + 60
            expect(targetAt(frame, { x: far, y: far }, pointer)).toBeNull()
          }
        }
  })

  it('at equal distance, the order of the handles decides', () => {
    // Both corners of the lower side are 22 px away.
    const frame = corners({ width: 88, height: 200 })
    const below = { x: 0, y: 100 }
    expect(targetAt(frame, below, 'touch')).toBe('move')
    const tiny = corners({ width: 0, height: 200 })
    expect(targetAt(tiny, { x: 0, y: 122 }, 'touch')).toBe('se')
  })

  it('a press inside moves, and one beside the frame does nothing', () => {
    const frame = corners({ width: 200, height: 100 }, 30)
    expect(targetAt(frame, { x: 40, y: 20 }, 'mouse')).toBe('move')
    expect(targetAt(frame, { x: 40, y: 120 }, 'mouse')).toBeNull()
  })
})

describe('arrowStep', () => {
  const inverse = (degrees: number, mirrored = false) => {
    const angle = (-degrees * Math.PI) / 180
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    const flip = mirrored ? -1 : 1
    return [cos, sin * flip, -sin, cos * flip, 0, 0] as const
  }

  it('arrow keys follow the screen in turned and mirrored views', () => {
    expect(arrowStep('right', inverse(0))).toEqual({ x: 1, y: 0 })
    expect(arrowStep('up', inverse(0))).toEqual({ x: 0, y: -1 })
    // Turned a quarter to the right, the top of the document points right.
    expect(arrowStep('right', inverse(90))).toEqual({ x: 0, y: -1 })
    expect(arrowStep('down', inverse(90))).toEqual({ x: 1, y: 0 })
    expect(arrowStep('right', inverse(180))).toEqual({ x: -1, y: 0 })
    expect(arrowStep('right', inverse(30))).toEqual({ x: 1, y: 0 })
    expect(arrowStep('down', inverse(0, true))).toEqual({ x: 0, y: -1 })
  })

  it('exactly between two directions, the horizontal one of the document wins', () => {
    for (const degrees of [45, 135, -45, -135])
      for (const key of ['left', 'right', 'up', 'down'] as const)
        expect(arrowStep(key, inverse(degrees)).y).toBe(0)
  })
})

it('points the resize cursor the way the handle moves on the screen', () => {
  const turned = (degrees: number, mirror = 1): Matrix => {
    const angle = (degrees * Math.PI) / 180
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    return [cos * mirror, sin * mirror, -sin, cos, 0, 0]
  }
  expect(resizeCursor('e', turned(0))).toBe('ew-resize')
  expect(resizeCursor('w', turned(0))).toBe('ew-resize')
  expect(resizeCursor('n', turned(0))).toBe('ns-resize')
  expect(resizeCursor('se', turned(0))).toBe('nwse-resize')
  expect(resizeCursor('ne', turned(0))).toBe('nesw-resize')
  expect(resizeCursor('e', turned(90))).toBe('ns-resize')
  expect(resizeCursor('n', turned(45))).toBe('nesw-resize')
  expect(resizeCursor('se', turned(0, -1))).toBe('nesw-resize')
})
