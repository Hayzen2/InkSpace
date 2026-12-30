import { describe, expect, it } from 'vitest'
import { cutBytes, movedArea, reversed } from '../../document/canvas-bounds'
import type { Rect, Size } from '../../geometry'
import {
  estimateCapacity,
  RASTER_BUDGET_CEILING,
  rasterBytes,
} from '../memory-budget'

const MiB = 1024 * 1024
const size = (width: number, height: number): Size => ({ width, height })
const bytesOf = ({ width, height }: Size) => rasterBytes(width, height)
const whole = (canvas: Size): Rect => ({ x: 0, y: 0, ...canvas })
const centred = (from: Size, to: Size): Rect => ({
  x: (from.width - to.width) / 2,
  y: (from.height - to.height) / 2,
  ...to,
})
const A4 = size(2480, 3508)

type Areas = (Rect | null)[]
interface Situation {
  // Pixels of other steps and layers of other documents.
  others?: number
  otherDisplay?: number
}

// The check before a change, as the engine asks for it: with the areas painted now, and
// those that the change will leave for its undo.
function changing(
  current: Size,
  next: Rect,
  painted: Areas,
  { others = 0, otherDisplay = 0 }: Situation = {},
) {
  const layers = painted.map((area) => ({ painted: area }))
  const left = painted.map((area) => ({
    painted: movedArea(area, current, next),
  }))
  return estimateCapacity(
    {
      kind: 'bounds',
      layers: painted.length,
      current,
      next: size(next.width, next.height),
      cut: cutBytes(layers, current, next),
      cutBack: cutBytes(left, next, reversed(current, next)),
      otherDisplay,
    },
    painted.length * bytesOf(current) +
      Math.max(bytesOf(current), otherDisplay) +
      others,
    RASTER_BUDGET_CEILING,
  )
}
// The check before an undo or a redo, which asks only for its own direction. `kept` are
// the cut pixels of the step.
function returning(
  current: Size,
  next: Rect,
  painted: Areas,
  kept: number,
  { others = 0, otherDisplay = 0 }: Situation = {},
) {
  return estimateCapacity(
    {
      kind: 'bounds',
      layers: painted.length,
      current,
      next: size(next.width, next.height),
      cut: cutBytes(
        painted.map((area) => ({ painted: area })),
        current,
        next,
      ),
      otherDisplay,
    },
    painted.length * bytesOf(current) +
      Math.max(bytesOf(current), otherDisplay) +
      kept +
      others,
    RASTER_BUDGET_CEILING,
  )
}
const layers = (count: number, area: Rect | null): Areas =>
  Array.from({ length: count }, () => area)

describe('memory of a change of the canvas', () => {
  const small = size(2048, 2048)
  const large = size(4096, 4096)
  const grown = centred(small, large)
  const back = reversed(small, grown)
  const artwork = movedArea(whole(small), small, grown)

  it('growing 8 layers from 2048 to 4096 needs 720, and so does its undo', () => {
    const change = changing(small, grown, layers(8, whole(small)))
    expect(change.peak / MiB).toBe(720)
    expect(change.steady / MiB).toBe(9 * 64)
    expect(returning(large, back, layers(8, artwork), 0).peak / MiB).toBe(720)
  })

  it('with 8 layers painted in the added area, undo needs 1104', () => {
    const undo = returning(large, back, layers(8, whole(large)), 0)
    expect(undo.peak / MiB).toBe(1104)
    expect(undo.over).toBe(true)
  })

  it('an area widened after growing counts at the next check', () => {
    const areas = layers(8, artwork)
    const before = returning(large, back, areas, 0)
    expect(before.peak / MiB).toBe(720)
    expect(before.over).toBe(false)
    areas.fill(whole(large))
    const after = returning(large, back, areas, 0)
    expect(after.peak / MiB).toBe(1104)
    expect(after.over).toBe(true)
  })

  it('layers marked as a whole before growing need 720 both ways', () => {
    const areas = layers(8, whole(small))
    expect(changing(small, grown, areas).peak / MiB).toBe(720)
    const left = areas.map((area) => movedArea(area, small, grown))
    expect(returning(large, back, left, 0).peak / MiB).toBe(720)
  })

  it('layers marked as a whole before a crop count every cut pixel', () => {
    const crop = centred(large, small)
    const known = changing(large, crop, layers(2, crop))
    const marked = changing(large, crop, layers(2, whole(large)))
    expect(known.peak / MiB).toBe(3 * 64 + 3 * 16)
    expect(marked.peak / MiB).toBe(3 * 64 + 3 * 16 + 2 * 48)
    expect(marked.steady / MiB).toBe(3 * 16 + 2 * 48)
  })

  it('a mixed change of 12 layers, 4096 × 2048 to 2048 × 4096, needs 1024 and 13 are refused', () => {
    const lying = size(4096, 2048)
    const upright = centred(lying, size(2048, 4096))
    const fits = changing(lying, upright, layers(12, whole(lying)))
    expect(fits.peak / MiB).toBe(1024)
    expect(fits.over).toBe(false)
    expect(changing(lying, upright, layers(13, whole(lying))).over).toBe(true)
  })

  const mostLayers = (canvas: Size, next: Rect) => {
    let count = 0
    while (
      count < 40 &&
      !changing(canvas, next, layers(count + 1, whole(canvas))).over
    )
      count++
    return count
  }
  // The highest point is that of a crop to almost nothing or of one that cuts almost
  // nothing.
  const crops = (canvas: Size) =>
    [size(1, 1), size(canvas.width - 1, canvas.height)].map((to) =>
      mostLayers(canvas, { x: 0, y: 0, ...to }),
    )
  it('cropping A4 fits 14 layers and not 15, 4096 × 4096 fits 7 and not 8', () => {
    expect(Math.min(...crops(A4))).toBe(14)
    expect(Math.min(...crops(large))).toBe(7)
  })
  it('growing A4 to 4096 × 4096 fits 9 and not 10', () => {
    expect(mostLayers(A4, centred(A4, large))).toBe(9)
  })

  it('undo of a crop beside a larger document needs more than the crop', () => {
    const crop: Rect = { x: 0, y: 0, width: 1024, height: 1024 }
    const otherDisplay = bytesOf(large)
    const beside = { otherDisplay, others: 2 * bytesOf(large) }
    const areas = layers(3, whole(small))
    const change = changing(small, crop, areas, beside)
    const undo = returning(
      size(1024, 1024),
      reversed(small, crop),
      layers(3, { x: 0, y: 0, width: 1024, height: 1024 }),
      3 * 12 * MiB,
      beside,
    )
    const alone = returning(small, crop, areas, 0, beside)
    expect(undo.peak - alone.peak).toBe(bytesOf(small) - 4 * MiB)
    // So the check before the crop already answers for its undo.
    expect(change.peak).toBe(undo.peak)
  })

  it('existing steps and other documents count', () => {
    const areas = layers(2, whole(small))
    const alone = changing(small, grown, areas)
    const beside = changing(small, grown, areas, { others: 800 * MiB })
    expect(beside.peak - alone.peak).toBe(800 * MiB)
    expect(alone.over).toBe(false)
    expect(beside.over).toBe(true)
  })
})
