import { describe, it, expect } from 'vitest'
import {
  INCHES,
  convert,
  sizeText,
  format,
  inspect,
  ratio,
  resolutions,
  type Unit,
} from './canvas'
import { MAX_DIMENSION, blankDocument, validateDocument } from './model'
import { density } from './png'

const physical = ['mm', 'cm', 'in'] as const
const STEP = 100_000_000n
const asValue = (steps: bigint) =>
  Number(`${steps / STEP}.${String(steps % STEP).padStart(8, '0')}`)

describe('canvas size conversion', () => {
  it('converts common sizes', () => {
    for (const dpi of resolutions) {
      expect(convert(25.4, 'mm', 'px', dpi)).toBe(dpi)
      expect(convert(2.54, 'cm', 'px', dpi)).toBe(dpi)
      expect(convert(1, 'in', 'px', dpi)).toBe(dpi)
    }
    expect(convert(210, 'mm', 'cm', 300)).toBe(21)
    expect(convert(210, 'mm', 'px', 300)).toBe(2480)
    expect(convert(2480, 'px', 'mm', 300)).toBe(209.97333333)
    expect(ratio(1920, 1080)).toBe('16:9')
  })

  it.each<[number, Unit, number, number]>([
    [135.89, 'mm', 150, 803],
    [135.88999999, 'mm', 150, 802],
    [135.89000001, 'mm', 150, 803],
    [10, 'in', 72.05, 721],
    [10, 'in', 72.04999999, 720],
    [6.625, 'in', 300, 1988],
    [0.3, 'mm', 127, 2],
    [0.01181102, 'in', 127, 1],
  ])('%d %s at %d DPI is %d px', (value, unit, dpi, px) => {
    expect(convert(value, unit, 'px', dpi)).toBe(px)
  })

  it('rounds exact halves up and their closest neighbours correctly', () => {
    let halves = 0
    // DPI in hundredths, so fractional resolutions stay whole numbers here.
    for (const hundredths of [7200n, 7250n, 9600n, 12700n, 15000n, 60000n])
      for (const unit of physical)
        for (let k = 0n; k < 4096n; k += 1n) {
          // The size of exactly k + 0.5 px, in steps, if it is a whole step.
          const a = (2n * k + 1n) * INCHES[unit].den * STEP * 100n
          const b = 2n * INCHES[unit].num * hundredths
          if (a % b) continue
          halves++
          const at = (steps: bigint) =>
            convert(asValue(steps), unit, 'px', Number(hundredths) / 100)
          const px = Number(k)
          if (
            at(a / b) !== px + 1 ||
            at(a / b - 1n) !== px ||
            at(a / b + 1n) !== px + 1
          )
            throw new Error(`${px}.5 px in ${unit} at ${hundredths}`)
        }
    expect(halves).toBeGreaterThan(5000)
  })

  it('returns every pixel size after converting it to a physical unit', () => {
    for (const dpi of [1, 72, 72.05, 119.88, 300, 599.99999999, 2400])
      for (const unit of physical)
        for (let px = 1; px <= MAX_DIMENSION; px++)
          if (convert(convert(px, 'px', unit, dpi), unit, 'px', dpi) !== px)
            throw new Error(`${px} px in ${unit} at ${dpi}`)
  })

  it('rounds for reading only, by unit', () => {
    expect(format(209.97333333, 'mm')).toBe('209.97')
    expect(format(20.99733333, 'cm')).toBe('20.997')
    expect(format(8.26666667, 'in')).toBe('8.2667')
    expect(format(210, 'mm')).toBe('210')
    expect(format(NaN, 'mm')).toBe('')
    expect(
      sizeText({
        width: 8,
        height: 297,
        unit: 'in',
        heightUnit: 'mm',
        dpi: 1,
      }),
    ).toBe('8 in × 297 mm')
  })
})

describe('canvas size validation', () => {
  const px = { width: 100, height: 100, unit: 'px' as Unit, dpi: 96 }

  it('accepts the limits', () => {
    for (const d of [
      { ...px, width: 1 },
      { ...px, width: MAX_DIMENSION, height: MAX_DIMENSION },
      { ...px, dpi: 1 },
      { ...px, dpi: 2400 },
      { ...px, width: 10.12345678, unit: 'mm' as Unit },
    ])
      expect(inspect(d)).toMatchObject({ error: '', field: null })
  })

  it.each([
    [{ width: NaN }, 'width', 'Enter a width.'],
    [{ height: NaN }, 'height', 'Enter a height.'],
    [{ width: 0 }, 'width', 'Width must be at least 1 px.'],
    [{ width: -1 }, 'width', 'Width must be at least 1 px.'],
    [{ height: 4097 }, 'height', 'Height is over the maximum of 4096 px'],
    [{ width: Infinity }, 'width', 'Width is over the maximum of 4096 px'],
    [{ width: 1e300 }, 'width', 'Width is over the maximum of 4096 px'],
    [{ width: 2.5 }, 'width', 'Width in pixels must be a whole number.'],
    [{ width: 0.01, unit: 'mm', dpi: 72 }, 'width', 'at least 1 px'],
    [{ width: 1.123456789, unit: 'mm' }, 'width', 'at most 8 decimal places'],
    [{ width: 1e-9, unit: 'mm' }, 'width', 'at most 8 decimal places'],
    [{ dpi: NaN }, 'dpi', 'Enter a DPI from 1 to 2400.'],
    [{ dpi: 0 }, 'dpi', 'Enter a DPI from 1 to 2400.'],
    [{ dpi: 2400.5 }, 'dpi', 'Enter a DPI from 1 to 2400.'],
    [{ dpi: 72.123456789 }, 'dpi', 'at most 8 decimal places'],
  ])('refuses %j', (change, field, message) => {
    const result = inspect({ ...px, ...change } as typeof px)
    expect(result.field).toBe(field)
    expect(result.error).toContain(message)
  })

  it('checks each side in its own unit', () => {
    expect(
      inspect({
        width: 8,
        height: 297,
        unit: 'in',
        heightUnit: 'mm',
        dpi: 300,
      }),
    ).toMatchObject({ width: 2400, height: 3508, error: '' })
  })

  it('accepts only resolutions a PNG can store', () => {
    expect(density(1)).toBeTruthy()
    expect(density(2400)).toBeTruthy()
  })
})

describe('project metadata', () => {
  it('accepts legacy archives and rejects invalid metadata', () => {
    expect(() => validateDocument(blankDocument())).not.toThrow()
    expect(() =>
      validateDocument({ ...blankDocument(), dpi: 5000 }),
    ).not.toThrow()
    for (const dpi of [-1, 0, NaN, Infinity])
      expect(() => validateDocument({ ...blankDocument(), dpi })).toThrow()
    expect(() =>
      validateDocument({ ...blankDocument(), background: 'invalid' }),
    ).toThrow()
  })
  it('refuses sizes above the canvas limit', () => {
    for (const size of [
      { width: 5120, height: 2880 },
      { width: 800, height: 10000 },
    ])
      expect(() => validateDocument({ ...blankDocument(), ...size })).toThrow()
  })
})
