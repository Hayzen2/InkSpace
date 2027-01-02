import { expect, it } from 'vitest'
import { stepText } from '../step-text'

it('names every kind of step', () => {
  expect(stepText({ kind: 'stroke', layer: 'Sky' })).toBe('Stroke on Sky')
  const to = { width: 1600, height: 1200 }
  expect(stepText({ kind: 'resize', to })).toBe('Resize to 1600 × 1200')
  expect(stepText({ kind: 'crop', to })).toBe('Crop to 1600 × 1200')
  expect(stepText({ kind: 'properties', dpi: 300 })).toBe('DPI to 300')
  expect(stepText({ kind: 'properties', background: '#ffffff' })).toBe(
    'Background changed',
  )
  expect(
    stepText({ kind: 'properties', dpi: 72.5, background: 'transparent' }),
  ).toBe('DPI and background changed')
})
