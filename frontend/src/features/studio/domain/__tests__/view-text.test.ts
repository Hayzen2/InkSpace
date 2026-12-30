import { expect, it } from 'vitest'
import { shownDegrees, viewText } from '../view-text'

const view = {
  zoom: 100,
  x: 0,
  y: 0,
  rotation: 0,
  mirrorX: false,
  mirrorY: false,
}

it('says how the view differs from an upright one', () => {
  expect(viewText(view)).toBe('')
  expect(viewText({ ...view, rotation: 15 })).toBe('15°')
  expect(viewText({ ...view, mirrorX: true })).toBe('mirrored')
  expect(viewText({ ...view, rotation: 15, mirrorX: true })).toBe(
    '-15° · mirrored',
  )
  expect(
    viewText({ ...view, rotation: 180, mirrorX: true, mirrorY: true }),
  ).toBe('180° · mirrored')
})

it('rounds to a tenth of a degree and never shows a negative zero', () => {
  expect(shownDegrees({ ...view, rotation: 12.345 })).toBe(12.3)
  expect(Object.is(shownDegrees({ ...view, rotation: -0.01 }), 0)).toBe(true)
})
