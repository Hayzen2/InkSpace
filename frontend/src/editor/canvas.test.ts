import { describe, it, expect } from 'vitest'
import { catalog, inspect, convert, ratio, resolutions } from './canvas'
import { blankDocument, validateDocument } from './model'
describe('canvas sizing', () => {
  it('rounds only at pixel boundaries', () => {
    for (const dpi of resolutions) {
      expect(convert(25.4, 'mm', 'px', dpi)).toBe(dpi)
      expect(convert(2.54, 'cm', 'px', dpi)).toBe(dpi)
      expect(convert(1, 'in', 'px', dpi)).toBe(dpi)
      expect(convert(convert(4096, 'px', 'in', dpi), 'in', 'px', dpi)).toBe(
        4096,
      )
    }
    expect(convert(210, 'mm', 'cm', 300)).toBe(21)
    expect(ratio(1920, 1080)).toBe('16:9')
  })
  it('keeps oversize choices in the catalog while enforcing the engine limit', () => {
    expect(new Set(catalog.map((p) => p.id)).size).toBe(catalog.length)
    for (const p of catalog) {
      const { width, height, error } = inspect(p)
      const check = () =>
        validateDocument({ ...blankDocument(), width, height })
      if (error) expect(check).toThrow()
      else expect(check).not.toThrow()
    }
    expect(inspect(catalog.find((p) => p.name === 'A4')!)).toMatchObject({
      width: 2480,
      height: 3508,
      error: '',
    })
    expect(inspect(catalog.find((p) => p.name === 'Large square')!).mib).toBe(
      64,
    )
  })
  it('accepts legacy archives and rejects invalid metadata', () => {
    expect(() => validateDocument(blankDocument())).not.toThrow()
    for (const dpi of [-1, 0, NaN, Infinity])
      expect(() => validateDocument({ ...blankDocument(), dpi })).toThrow()
    expect(() =>
      validateDocument({ ...blankDocument(), background: 'invalid' }),
    ).toThrow()
  })
})
