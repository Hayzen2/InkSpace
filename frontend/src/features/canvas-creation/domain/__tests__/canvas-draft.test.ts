import { describe, expect, it } from 'vitest'
import { catalog, type Preset } from '../../presets/preset-catalog'
import { units, type Unit } from '../../../../shared/canvas-dimensions'
import {
  canLock,
  inspectDraft,
  isEdited,
  fromPreset,
  orient,
  orientation,
  printSize,
  setDpi,
  setSide,
  setUnit,
  draftSettings,
  shownText,
  swapSides,
  toggleLock,
  type CanvasDraft,
} from '../canvas-draft'

const named = (name: string) =>
  fromPreset(catalog.find((p) => p.name === name)!)
const custom = (
  width: number,
  height: number,
  unit: Unit,
  dpi: number,
): CanvasDraft =>
  fromPreset({
    id: 'x',
    name: 'Custom',
    category: 'Custom',
    width,
    height,
    unit,
    dpi,
    background: '#ffffff',
  })
const pixels = (d: CanvasDraft) => {
  const { width, height } = inspectDraft(d)
  return [width, height]
}
const fields = (d: CanvasDraft) => [
  shownText(d, 'width'),
  shownText(d, 'height'),
]
// Saves the settings the way storage does, then opens them again.
const reuse = (d: CanvasDraft) =>
  fromPreset({
    id: 'saved',
    name: 'Saved',
    category: 'Custom',
    ...JSON.parse(JSON.stringify(draftSettings(d))),
  } as Preset)

// A small repeatable random generator, so a failure can be reproduced.
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

describe('units', () => {
  it('shows A4 in every unit and returns to the entered size', () => {
    let d = named('A4')
    d = setUnit(d, 'px')
    expect(fields(d)).toEqual(['2480', '3508'])
    d = setUnit(d, 'in')
    expect(fields(d)).toEqual(['8.2677', '11.6929'])
    d = setUnit(d, 'cm')
    expect(fields(d)).toEqual(['21', '29.7'])
    d = setUnit(d, 'mm')
    expect(fields(d)).toEqual(['210', '297'])
    expect(isEdited(d)).toBe(false)
  })

  it('never changes a preset by switching units, in any order', () => {
    const next = random(7)
    for (const p of catalog) {
      let d = fromPreset(p)
      const before = pixels(d)
      for (let i = 0; i < 100; i++) {
        d = setUnit(d, units[Math.floor(next() * units.length)])
        expect(pixels(d)).toEqual(before)
      }
      expect(isEdited(setUnit(d, p.unit))).toBe(false)
    }
  })
})

describe('editing one side', () => {
  it('keeps the other side exactly as entered', () => {
    const d = setSide(setUnit(named('A4'), 'in'), 'width', 8)
    expect(d.height).toEqual({ value: 297, unit: 'mm' })
    expect(pixels(d)).toEqual([2400, 3508])
  })

  it('does not move the other side by a pixel for any pair of units', () => {
    const next = random(11)
    for (const from of units)
      for (const to of units)
        for (let i = 0; i < 300; i++) {
          const size = () =>
            from === 'px'
              ? 1 + Math.floor(next() * 4000)
              : Math.round(next() * 1e6) / 1e4 + 0.1
          const d = setUnit(custom(size(), size(), from, 127), to)
          expect(pixels(setSide(d, 'width', 3))[1]).toBe(pixels(d)[1])
          expect(pixels(setSide(d, 'height', 3))[0]).toBe(pixels(d)[0])
        }
  })
})

describe('resolution', () => {
  it('keeps the print size with a physical unit shown', () => {
    const d = setDpi(named('A4'), 150)
    expect(pixels(d)).toEqual([1240, 1754])
    expect(fields(d)).toEqual(['210', '297'])
  })

  it('keeps whole pixels with px shown', () => {
    const d = setDpi(setUnit(named('A4'), 'px'), 150)
    expect(pixels(d)).toEqual([2480, 3508])
    expect(printSize(d)).toBe('419.95 × 594.02 mm')
    expect(fields(setUnit(d, 'mm'))).toEqual(['419.95', '594.02'])
  })

  it('keeps the print size of a pixel canvas shown in inches, twice', () => {
    let d = setUnit(custom(600, 300, 'px', 300), 'in')
    d = setDpi(d, 600)
    expect(pixels(d)).toEqual([1200, 600])
    d = setDpi(d, 150)
    expect(pixels(d)).toEqual([300, 150])
    expect(fields(d)).toEqual(['2', '1'])
  })

  it('survives an empty field while typing', () => {
    const d = setDpi(setDpi(setUnit(named('A4'), 'px'), NaN), 600)
    expect(pixels(d)).toEqual([2480, 3508])
    const physical = setDpi(setDpi(named('A4'), NaN), 150)
    expect(pixels(physical)).toEqual([1240, 1754])
  })
})

describe('orientation', () => {
  it('swaps only when needed', () => {
    const a4 = named('A4')
    expect(orient(a4, 'portrait')).toBe(a4)
    expect(pixels(orient(a4, 'landscape'))).toEqual([3508, 2480])
    expect(isEdited(orient(orient(a4, 'landscape'), 'portrait'))).toBe(false)
  })
  it('leaves a square alone', () => {
    const square = named('Square')
    expect(orientation(square)).toBeNull()
    expect(orient(square, 'landscape')).toBe(square)
    expect(orient(square, 'portrait')).toBe(square)
  })
  it('swaps sides together with their units', () => {
    const d = swapSides(setSide(setUnit(named('A4'), 'in'), 'width', 8))
    expect(d.width).toEqual({ value: 297, unit: 'mm' })
    expect(pixels(d)).toEqual([3508, 2400])
  })
})

describe('ratio lock', () => {
  it('follows the edited side and does not drift', () => {
    let d = toggleLock(custom(1800, 1200, 'px', 300))
    for (let i = 0; i < 50; i++)
      d = setSide(d, i % 2 ? 'width' : 'height', 101 + i * 7)
    d = setSide(d, 'width', 900)
    expect(pixels(d)).toEqual([900, 600])
    d = setSide(swapSides(d), 'height', 1500)
    expect(pixels(d)).toEqual([1000, 1500])
  })

  it('uses whole pixels once an edit is made in px', () => {
    // 100.4 × 200.4 px behind the scenes, 100 × 200 on the canvas.
    const d = setUnit(toggleLock(custom(1.004, 2.004, 'in', 100)), 'px')
    expect(pixels(setSide(d, 'width', 1000))).toEqual([1000, 2000])
  })

  it('keeps entered proportions with a physical unit shown', () => {
    const d = setSide(toggleLock(named('A4')), 'width', 105)
    expect(d.height).toEqual({ value: 148.5, unit: 'mm' })
  })

  it('works across sides entered in different units', () => {
    const mixed = setSide(
      setUnit(custom(25.4, 50.8, 'mm', 300), 'in'),
      'width',
      2,
    )
    const d = setSide(toggleLock(mixed), 'width', 3)
    expect(d.height).toEqual({ value: 3, unit: 'in' })
  })

  it('leaves the other side alone for an unusable value', () => {
    const d = setSide(toggleLock(named('A4')), 'width', NaN)
    expect(d.height).toEqual({ value: 297, unit: 'mm' })
    expect(canLock(custom(NaN, 10, 'px', 96))).toBe(false)
    expect(setSide(d, 'width', 105).height.value).toBe(148.5)
  })

  it('is off after choosing a preset', () => {
    expect(named('A4').ratio).toBeNull()
  })
})

describe('presets', () => {
  it('notices a change in every setting', () => {
    const a4 = named('A4')
    for (const change of [
      setSide(a4, 'width', 211),
      setSide(a4, 'height', 296),
      setUnit(a4, 'cm'),
      setDpi(a4, 150),
      orient(a4, 'landscape'),
      { ...a4, background: 'transparent' },
    ])
      expect(isEdited(change)).toBe(true)
    expect(isEdited(setSide(setSide(a4, 'width', 1), 'width', 210))).toBe(false)
  })

  it('stores the entered size, not the shown one', () => {
    const d = setUnit(custom(0.3, 0.3, 'mm', 127), 'in')
    expect(fields(d)).toEqual(['0.0118', '0.0118'])
    expect(draftSettings(d)).toMatchObject({
      width: 0.3,
      unit: 'mm',
      view: 'in',
    })
    const again = reuse(d)
    expect(pixels(again)).toEqual([2, 2])
    expect(again.unit).toBe('in')
    expect(isEdited(again)).toBe(false)
  })

  it('gives the same pixels when reused, for every pair of units', () => {
    const next = random(23)
    for (const from of units)
      for (const to of units)
        for (let i = 0; i < 500; i++) {
          const size = () =>
            from === 'px'
              ? 1 + Math.floor(next() * 4096)
              : Math.round(next() * 1e10) / 1e8 + 0.1
          const dpi = [127, 300, 72.05, 599.99999999][i % 4]
          const d = setUnit(custom(size(), size(), from, dpi), to)
          expect(pixels(reuse(d))).toEqual(pixels(d))
        }
  })

  it('keeps sides entered in different units', () => {
    const d = setSide(setUnit(named('A4'), 'in'), 'width', 8)
    expect(draftSettings(d)).toMatchObject({
      width: 8,
      unit: 'in',
      height: 297,
      heightUnit: 'mm',
    })
    expect(pixels(reuse(d))).toEqual([2400, 3508])
  })

  it('does not change its input', () => {
    const d = Object.freeze({ ...toggleLock(named('A4')) })
    setSide(d, 'width', 1)
    setDpi(d, 1)
    swapSides(d)
    expect(pixels(d)).toEqual([2480, 3508])
  })
})
