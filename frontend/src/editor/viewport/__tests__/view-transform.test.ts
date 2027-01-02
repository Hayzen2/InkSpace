import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Point, Size } from '../../geometry'
import { FakeDOMMatrix } from '../../test-support/fake-dom-matrix'
import { seeded } from '../../test-support/seeded-random'
import {
  afterBounds,
  centreOn,
  fitView,
  invert,
  isCanvasVisible,
  mapPoint,
  MAX_ZOOM,
  MIN_ZOOM,
  mirrorAt,
  shownAngle,
  turnAt,
  viewMatrix,
  visibleCorners,
  wheelFactor,
  zoomAt,
  zoomTo,
  type ViewState,
} from '../view-transform'

beforeAll(() => {
  vi.stubGlobal('DOMMatrix', FakeDOMMatrix)
})

const upright: ViewState = {
  zoom: 100,
  x: 0,
  y: 0,
  rotation: 0,
  mirrorX: false,
  mirrorY: false,
}
const MIRRORS = [
  { mirrorX: false, mirrorY: false },
  { mirrorX: true, mirrorY: false },
  { mirrorX: false, mirrorY: true },
  { mirrorX: true, mirrorY: true },
]
const CENTRE = { x: 0, y: 0 }

// Views, canvases, viewports and points as they can occur, always the same ones.
function* randomViews(count = 1000) {
  const random = seeded(7)
  const between = (low: number, high: number) => low + random() * (high - low)
  const whole = (low: number, high: number) => Math.round(between(low, high))
  for (let i = 0; i < count; i++) {
    const canvas =
      i % 10 === 0
        ? { width: 1, height: 1 }
        : i % 10 === 1
          ? { width: 4096, height: 4096 }
          : { width: whole(1, 4096), height: whole(1, 4096) }
    const viewport = { width: between(200, 2000), height: between(200, 1200) }
    const view: ViewState = {
      zoom: between(3, 600),
      x: between(-3000, 3000),
      y: between(-3000, 3000),
      rotation: between(-180, 180),
      mirrorX: random() < 0.5,
      mirrorY: random() < 0.5,
    }
    const at = {
      x: between(-0.5, 0.5) * viewport.width,
      y: between(-0.5, 0.5) * viewport.height,
    }
    yield { canvas, viewport, view, at, random, between }
  }
}

// `at` is relative to the middle of the viewport, the matrix to its corner.
const inViewport = (at: Point, viewport: Size) => ({
  x: at.x + viewport.width / 2,
  y: at.y + viewport.height / 2,
})
const under = (view: ViewState, canvas: Size, viewport: Size, at: Point) =>
  mapPoint(invert(viewMatrix(view, canvas, viewport)), inViewport(at, viewport))
const onScreen = (view: ViewState, canvas: Size, viewport: Size, at: Point) =>
  mapPoint(viewMatrix(view, canvas, viewport), at)
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

function expectSameView(a: ViewState, b: ViewState, precision = 9) {
  for (const key of ['zoom', 'x', 'y', 'rotation'] as const)
    expect(a[key]).toBeCloseTo(b[key], precision)
  expect([a.mirrorX, a.mirrorY]).toEqual([b.mirrorX, b.mirrorY])
}

describe('the matrix', () => {
  it('maps to the screen and back within 0.000001 px', () => {
    let worst = 0
    for (const { canvas, viewport, view, between } of randomViews()) {
      const matrix = viewMatrix(view, canvas, viewport)
      const point = {
        x: between(0, canvas.width),
        y: between(0, canvas.height),
      }
      const back = mapPoint(invert(matrix), mapPoint(matrix, point))
      worst = Math.max(worst, gap(point, back))
    }
    expect(worst).toBeLessThan(1e-6)
  })

  it('puts the canvas in the middle, turned clockwise and then mirrored', () => {
    const canvas = { width: 200, height: 100 }
    const viewport = { width: 800, height: 600 }
    const place = (view: Partial<ViewState>, x: number, y: number) =>
      onScreen({ ...upright, ...view }, canvas, viewport, { x, y })
    expect(place({}, 0, 0)).toEqual({ x: 300, y: 250 })
    expect(place({ zoom: 200, x: 10, y: -5 }, 0, 0)).toEqual({ x: 210, y: 195 })
    // The top left corner goes to the top right.
    expect(place({ rotation: 90 }, 0, 0)).toEqual({ x: 450, y: 200 })
    expect(place({ rotation: 90, mirrorX: true }, 0, 0)).toEqual({
      x: 350,
      y: 200,
    })
    expect(place({ rotation: 90, mirrorY: true }, 0, 0)).toEqual({
      x: 450,
      y: 400,
    })
  })
})

describe('view commands', () => {
  it('keeps the point under the pointer when zooming, turning and mirroring', () => {
    let worst = 0
    for (const { canvas, viewport, view, at, between } of randomViews()) {
      const before = under(view, canvas, viewport, at)
      for (const next of [
        zoomAt(view, between(0.5, 2), at),
        zoomTo(view, between(1, 700), at),
        turnAt(view, between(-360, 360), at),
        mirrorAt(view, 'x', at),
        mirrorAt(view, 'y', at),
      ])
        worst = Math.max(worst, gap(before, under(next, canvas, viewport, at)))
    }
    expect(worst).toBeLessThan(1e-6)
  })

  it('ends exactly at 5 and 600 percent', () => {
    const at = { x: 40, y: -20 }
    expect(zoomAt({ ...upright, zoom: 599 }, 2, at).zoom).toBe(600)
    expect(zoomAt({ ...upright, zoom: 6 }, 0.5, at).zoom).toBe(5)
    expect(zoomTo(upright, 9999, at).zoom).toBe(MAX_ZOOM)
    expect(zoomTo(upright, 1, at).zoom).toBe(MIN_ZOOM)
    const limit = { ...upright, zoom: 600, x: 12 }
    expect(zoomAt(limit, 2, at)).toEqual(limit)
  })

  it('adds up 200 small zoom steps without loss', () => {
    const canvas = { width: 1280, height: 800 }
    const viewport = { width: 1000, height: 700 }
    const at = { x: 123.4, y: -56.7 }
    let view: ViewState = { ...upright, zoom: 83.3, rotation: 20 }
    const before = under(view, canvas, viewport, at)
    for (let i = 0; i < 200; i++) view = zoomAt(view, 1.001, at)
    expect(view.zoom).toBeCloseTo(83.3 * 1.001 ** 200, 9)
    expect(gap(before, under(view, canvas, viewport, at))).toBeLessThan(1e-6)
    for (let i = 0; i < 200; i++) view = zoomAt(view, 1 / 1.001, at)
    expectSameView(view, { ...upright, zoom: 83.3, rotation: 20 })
  })

  it('turns in the shown direction in all four mirror states', () => {
    const canvas = { width: 100, height: 100 }
    const viewport = { width: 400, height: 400 }
    for (const mirrors of MIRRORS) {
      const view = { ...upright, rotation: 20, ...mirrors }
      const angleOf = (view: ViewState) => {
        const middle = onScreen(view, canvas, viewport, { x: 50, y: 50 })
        const right = onScreen(view, canvas, viewport, { x: 60, y: 50 })
        return Math.atan2(right.y - middle.y, right.x - middle.x)
      }
      const turned = angleOf(turnAt(view, 15, CENTRE)) - angleOf(view)
      // On the screen, y points down, so clockwise is positive.
      expect((turned + 2 * Math.PI) % (2 * Math.PI)).toBeCloseTo(Math.PI / 12)
      expect(shownAngle(turnAt(view, 15, CENTRE)) - shownAngle(view)).toBe(15)
    }
  })

  it('24 turns of 15 degrees and two mirrorings return the view', () => {
    const at = { x: 31, y: 77 }
    for (const mirrors of MIRRORS) {
      const start = { ...upright, zoom: 40, x: 9, rotation: 30, ...mirrors }
      let view: ViewState = start
      for (let i = 0; i < 24; i++) view = turnAt(view, 15, at)
      expectSameView(view, start)
      for (const axis of ['x', 'y'] as const)
        expectSameView(mirrorAt(mirrorAt(start, axis, at), axis, at), start)
    }
  })

  it('mirrors the screen at 30 degrees', () => {
    const canvas = { width: 300, height: 200 }
    const viewport = { width: 800, height: 600 }
    const view = { ...upright, zoom: 80, x: 25, y: 10, rotation: 30 }
    const corner = onScreen(view, canvas, viewport, { x: 0, y: 0 })
    const across = mirrorAt(view, 'x', CENTRE)
    const down = mirrorAt(view, 'y', CENTRE)
    expect(
      gap(onScreen(across, canvas, viewport, { x: 0, y: 0 }), {
        x: 800 - corner.x,
        y: corner.y,
      }),
    ).toBeLessThan(1e-9)
    expect(
      gap(onScreen(down, canvas, viewport, { x: 0, y: 0 }), {
        x: corner.x,
        y: 600 - corner.y,
      }),
    ).toBeLessThan(1e-9)
  })

  it('keeps the angle above -180 up to 180', () => {
    const turn = (degrees: number) => turnAt(upright, degrees, CENTRE).rotation
    expect(turn(270)).toBe(-90)
    expect(turn(-180)).toBe(180)
    expect(turn(180)).toBe(180)
    expect(turn(725)).toBe(5)
    expect(turn(-360)).toBe(0)
    expect(shownAngle({ ...upright, rotation: 180, mirrorX: true })).toBe(180)
  })

  it('centres a point of the document', () => {
    for (const { canvas, viewport, view, between } of randomViews(100)) {
      const point = {
        x: between(0, canvas.width),
        y: between(0, canvas.height),
      }
      const centred = centreOn(view, canvas, point)
      expect(gap(under(centred, canvas, viewport, CENTRE), point)).toBeLessThan(
        1e-6,
      )
      expect({ ...centred, x: view.x, y: view.y }).toEqual(view)
    }
  })
})

describe('fitting', () => {
  const viewport = { width: 1000, height: 700 }
  // The box around the canvas on the screen.
  const boxOf = (view: ViewState, canvas: Size, size = viewport) => {
    const corners = [
      { x: 0, y: 0 },
      { x: canvas.width, y: 0 },
      { x: 0, y: canvas.height },
      { x: canvas.width, y: canvas.height },
    ].map((point) => onScreen(view, canvas, size, point))
    const xs = corners.map(({ x }) => x)
    const ys = corners.map(({ y }) => y)
    return {
      left: Math.min(...xs),
      top: Math.min(...ys),
      right: Math.max(...xs),
      bottom: Math.max(...ys),
    }
  }

  it('fits at 0, 45 and 90 degrees, never above 100 percent, below 5 percent when needed', () => {
    for (const rotation of [0, 45, 90, -135, 180])
      for (const canvas of [
        { width: 1280, height: 800 },
        { width: 4096, height: 4096 },
        { width: 4096, height: 1 },
        { width: 1, height: 1 },
      ])
        for (const mirrors of MIRRORS) {
          const start = { ...upright, zoom: 300, x: 99, rotation, ...mirrors }
          const view = fitView(start, canvas, viewport)
          expect(view).toMatchObject({ rotation, ...mirrors })
          expect(view.zoom).toBeLessThanOrEqual(100)
          const box = boxOf(view, canvas)
          // Centring on whole pixels may use up to one of the 24 px.
          expect(box.left).toBeGreaterThanOrEqual(23)
          expect(box.top).toBeGreaterThanOrEqual(23)
          expect(box.right).toBeLessThanOrEqual(977)
          expect(box.bottom).toBeLessThanOrEqual(677)
          // It fills the space, unless it is shown at its full size.
          const touches =
            box.right - box.left > 951.9 || box.bottom - box.top > 651.9
          expect(touches || view.zoom === 100).toBe(true)
        }
    const small = { width: 200, height: 170 }
    const large = { width: 4096, height: 4096 }
    expect(fitView(upright, large, small).zoom).toBeCloseTo(12200 / 4096)
    // A viewport without room for the space around the canvas.
    expect(fitView(upright, large, { width: 20, height: 20 }).zoom).toBeCloseTo(
      100 / 4096,
    )
  })

  it('puts the edges of the canvas on whole pixels at quarter turns', () => {
    for (const rotation of [0, 90, 180, -90])
      for (const size of [
        { width: 1001, height: 700 },
        { width: 1000.5, height: 699.25 },
      ]) {
        const view = fitView(
          { ...upright, rotation },
          { width: 301, height: 200 },
          size,
        )
        expect(view.zoom).toBe(100)
        const box = boxOf(view, { width: 301, height: 200 }, size)
        for (const edge of Object.values(box))
          expect(Math.abs(edge - Math.round(edge))).toBeLessThan(1e-9)
        expect(Math.max(Math.abs(view.x), Math.abs(view.y))).toBeLessThan(1)
      }
  })

  it('zooms in from a fit of 3 percent without a jump, and not out', () => {
    const fitted = { ...upright, zoom: 3 }
    expect(zoomAt(fitted, 1.1, CENTRE).zoom).toBeCloseTo(3.3, 12)
    expect(zoomAt(fitted, 0.8, CENTRE)).toEqual(fitted)
    expect(zoomAt({ ...upright, zoom: 5.2 }, 0.8, CENTRE).zoom).toBe(5)
  })
})

describe('changing the canvas', () => {
  it('keeps every kept pixel in place after a bounds change', () => {
    let worst = 0
    for (const { canvas, viewport, view, between } of randomViews()) {
      const bounds = {
        x: Math.round(between(-300, canvas.width - 1)),
        y: Math.round(between(-300, canvas.height - 1)),
        width: Math.round(between(1, 4096)),
        height: Math.round(between(1, 4096)),
      }
      const point = {
        x: between(0, canvas.width),
        y: between(0, canvas.height),
      }
      const moved = { x: point.x - bounds.x, y: point.y - bounds.y }
      worst = Math.max(
        worst,
        gap(
          onScreen(view, canvas, viewport, point),
          onScreen(afterBounds(view, canvas, bounds), bounds, viewport, moved),
        ),
      )
    }
    expect(worst).toBeLessThan(1e-6)
  })

  it('sees whether any part of a turned canvas is visible', () => {
    const canvas = { width: 200, height: 200 }
    const viewport = { width: 400, height: 400 }
    const visible = (view: Partial<ViewState>) =>
      isCanvasVisible({ ...upright, ...view }, canvas, viewport)
    expect(visible({})).toBe(true)
    expect(visible({ x: 299 })).toBe(true)
    expect(visible({ x: 301 })).toBe(false)
    expect(visible({ y: -301 })).toBe(false)
    // Turned by 45 degrees, its corner reaches 141 px from its middle.
    expect(visible({ x: 340, rotation: 45 })).toBe(true)
    expect(visible({ x: 342, rotation: 45 })).toBe(false)
    // Only the boxes around both overlap here, not the corners themselves.
    expect(visible({ x: 280, y: 280, rotation: 45 })).toBe(false)
    expect(visible({ x: 260, y: 260, rotation: 45 })).toBe(true)
    // The viewport lies completely inside.
    expect(visible({ zoom: 600, rotation: 10 })).toBe(true)
  })

  it('gives the visible area in the document', () => {
    const canvas = { width: 200, height: 100 }
    const viewport = { width: 400, height: 300 }
    const view = { ...upright, zoom: 200, mirrorX: true }
    const inverse = invert(viewMatrix(view, canvas, viewport))
    const corners = visibleCorners(inverse, viewport)
    ;[
      { x: 200, y: -25 },
      { x: 0, y: -25 },
      { x: 0, y: 125 },
      { x: 200, y: 125 },
    ].forEach((expected, i) =>
      expect(gap(corners[i], expected)).toBeLessThan(1e-9),
    )
  })
})

describe('the wheel', () => {
  const PIXEL = 0
  const LINE = 1
  const PAGE = 2
  const factor = (deltaY: number, deltaMode = PIXEL, ctrlKey = false) =>
    wheelFactor({ deltaY, deltaMode, ctrlKey }, 700)

  it('zooms 10 percent for 100 px, by lines and pages, and at most by 1.25', () => {
    expect(factor(-100)).toBeCloseTo(1.1, 12)
    expect(factor(100)).toBeCloseTo(1 / 1.1, 12)
    expect(factor(-1) ** 100).toBeCloseTo(1.1, 9)
    expect(factor(-3, LINE)).toBeCloseTo(factor(-48), 12)
    expect(factor(0.1, PAGE)).toBeCloseTo(factor(70), 12)
    expect(factor(-10, PIXEL, true)).toBeCloseTo(Math.exp(0.1), 12)
    expect(factor(-1, PAGE)).toBe(1.25)
    expect(factor(1, PAGE)).toBe(1 / 1.25)
    expect(factor(500, PIXEL, true)).toBe(1 / 1.25)
    expect(factor(0)).toBe(1)
  })
})
