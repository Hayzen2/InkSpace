import { describe, expect, it } from 'vitest'
import type { Point } from '../../../../editor/geometry'
import { seeded } from '../../../../editor/test-support/seeded-random'
import type { ViewState } from '../../../../editor/viewport/view-transform'
import {
  moveTwoFingers,
  startTwoFingers,
  type TwoFingerStart,
} from '../two-finger-gesture'

type Fingers = readonly [Point, Point]

const view = (changes: Partial<ViewState> = {}): ViewState => ({
  zoom: 100,
  x: 30,
  y: -20,
  rotation: 0,
  mirrorX: false,
  mirrorY: false,
  ...changes,
})
// Two fingers around a point, this far apart.
const apart = (
  distance: number,
  middle: Point = { x: 0, y: 0 },
  angle = 0,
): Fingers => {
  const x = (Math.cos(angle) * distance) / 2
  const y = (Math.sin(angle) * distance) / 2
  return [
    { x: middle.x - x, y: middle.y - y },
    { x: middle.x + x, y: middle.y + y },
  ]
}
// Runs a whole gesture and returns every view on the way.
function follow(from: ViewState, path: readonly Fingers[]) {
  let start: TwoFingerStart = startTwoFingers(from, path[0])
  return path.slice(1).map((fingers) => {
    const moved = moveTwoFingers(start, fingers)
    start = moved.start
    return moved.view
  })
}
const last = <T>(values: readonly T[]) => values[values.length - 1]
const steps = (from: number, to: number, count: number) =>
  Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count)
// What lies under a point of the screen, as a share of the canvas at full size. The
// rotation stays the same during a gesture, so it can be left out.
const under = ({ zoom, x, y }: ViewState, at: Point) => ({
  x: ((at.x - x) * 100) / zoom,
  y: ((at.y - y) * 100) / zoom,
})
function expectClose(a: ViewState, b: ViewState) {
  expect(a.zoom).toBeCloseTo(b.zoom, 9)
  expect(a.x).toBeCloseTo(b.x, 9)
  expect(a.y).toBeCloseTo(b.y, 9)
}

describe('two fingers', () => {
  it('a slow pinch ends where a fast one does', () => {
    const from = apart(100, { x: 10, y: 20 })
    const to = apart(237, { x: -35, y: 61 })
    const slow = steps(0, 1, 300).map((part): Fingers => [
      {
        x: from[0].x + (to[0].x - from[0].x) * part,
        y: from[0].y + (to[0].y - from[0].y) * part,
      },
      {
        x: from[1].x + (to[1].x - from[1].x) * part,
        y: from[1].y + (to[1].y - from[1].y) * part,
      },
    ])
    const fast = last(follow(view(), [from, to]))
    expect(fast.zoom).toBeCloseTo(237, 9)
    expectClose(last(follow(view(), slow)), fast)
  })

  it('the point under the middle stays there', () => {
    for (const [zoom, distance] of [
      [100, 160],
      [80, 41],
      // Beyond the limits.
      [8, 24],
      [500, 900],
    ]) {
      const start = view({ zoom, rotation: 33, mirrorX: true })
      const from = { x: 40, y: -70 }
      const to = { x: -90, y: 25 }
      const [end] = follow(start, [apart(100, from), apart(distance, to)])
      expect(under(end, to).x).toBeCloseTo(under(start, from).x, 9)
      expect(under(end, to).y).toBeCloseTo(under(start, from).y, 9)
      expect(end.zoom).toBeGreaterThanOrEqual(5)
      expect(end.zoom).toBeLessThanOrEqual(600)
    }
    expect(last(follow(view({ zoom: 8 }), [apart(100), apart(24)])).zoom).toBe(
      5,
    )
    expect(
      last(follow(view({ zoom: 500 }), [apart(100), apart(900)])).zoom,
    ).toBe(600)
  })

  it('fingers that start 0, 1 and 23 px apart give finite views and no jump', () => {
    for (const distance of [0, 1, 23]) {
      const views = follow(
        view(),
        steps(distance, 60, 60).map((length) => apart(length)),
      )
      let before = 100
      for (const { zoom, x, y } of views) {
        expect([zoom, x, y].every(Number.isFinite)).toBe(true)
        // One step opens the fingers by at most 1 px of at least 24.
        expect(zoom / before).toBeLessThan(1.05)
        before = zoom
      }
      expect(last(views).zoom).toBeCloseTo(250, 9)
    }
  })

  it('coming back from beyond a limit changes the zoom again where it was reached', () => {
    const [beyond, reached, back] = follow(view({ zoom: 300 }), [
      apart(100),
      apart(400),
      apart(200),
      apart(190),
    ])
    expect(beyond.zoom).toBe(600)
    expect(reached.zoom).toBe(600)
    expect(back.zoom).toBeCloseTo(570, 9)
  })

  it('turning the fingers changes nothing', () => {
    const views = follow(
      view({ rotation: 20 }),
      steps(0, 6, 40).map((angle) => apart(120, { x: 5, y: 6 }, angle)),
    )
    for (const turned of views) {
      expectClose(turned, view())
      expect(turned.rotation).toBe(20)
    }
  })

  const small = view({ zoom: 3 })
  it('from 3 percent, opening to 4 and closing returns to 3 and not lower', () => {
    const [open, closed, further] = follow(small, [
      apart(90),
      apart(120),
      apart(90),
      apart(30),
    ])
    expect(open.zoom).toBeCloseTo(4, 9)
    expect(closed.zoom).toBeCloseTo(3, 9)
    expect(further.zoom).toBe(3)
  })

  it('from 3 percent, opening to 5 or 8 and closing stops at 5', () => {
    for (const zoom of [5, 8]) {
      const distances = [
        ...steps(90, 30 * zoom, 50),
        ...steps(30 * zoom, 30, 50),
      ]
      const views = follow(
        small,
        distances.map((distance) => apart(distance)),
      )
      expect(Math.max(...views.map((v) => v.zoom))).toBeCloseTo(zoom, 9)
      expect(last(views).zoom).toBe(5)
      // No step is larger than the change of the fingers.
      views.reduce((before, after, i) => {
        const fingers = distances[i + 1] / distances[i]
        const step = after.zoom / before.zoom
        expect(Math.abs(Math.log(step))).toBeLessThanOrEqual(
          Math.abs(Math.log(fingers)) + 1e-9,
        )
        return after
      }, small)
    }
  })

  it('a new gesture after that starts with the limit of 5', () => {
    const [, end] = follow(small, [apart(90), apart(240), apart(30)])
    expect(startTwoFingers(end, apart(90)).lowest).toBe(5)
    expect(last(follow(end, [apart(90), apart(30)])).zoom).toBe(5)
  })

  it('10,000 random gestures never give a value that is not finite or outside the limits', () => {
    const random = seeded(11)
    const between = (low: number, high: number) => low + random() * (high - low)
    const finger = () => ({ x: between(-900, 900), y: between(-600, 600) })
    for (let i = 0; i < 10_000; i++) {
      const start = view({
        zoom: random() < 0.2 ? between(0.5, 5) : between(5, 600),
        x: between(-3000, 3000),
        y: between(-3000, 3000),
      })
      const lowest = Math.min(5, start.zoom)
      const together = finger()
      const path: Fingers[] = [
        random() < 0.1 ? [together, together] : [finger(), finger()],
        [finger(), finger()],
        [finger(), finger()],
        [finger(), finger()],
      ]
      for (const { zoom, x, y } of follow(start, path)) {
        if (![zoom, x, y].every(Number.isFinite) || zoom < lowest || zoom > 600)
          expect.fail(`${JSON.stringify(start)} gave ${zoom}, ${x}, ${y}`)
      }
    }
  })
})
