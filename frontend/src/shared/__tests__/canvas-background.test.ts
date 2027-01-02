import { expect, it } from 'vitest'
import { backgroundOf, modeOf } from '../canvas-background'

it('finds the choice for a background and leads back to it', () => {
  for (const [background, mode] of [
    ['#ffffff', 'White'],
    ['transparent', 'Transparent'],
    ['#336699', 'Custom'],
  ] as const) {
    expect(modeOf(background)).toBe(mode)
    expect(backgroundOf(mode, '#336699')).toBe(background)
  }
  expect(modeOf('#FFFFFF')).toBe('White')
})
