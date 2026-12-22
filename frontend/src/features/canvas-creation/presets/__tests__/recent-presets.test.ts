import { describe, expect, it } from 'vitest'
import {
  readRecent,
  rememberRecent,
  removeRecent,
  renameRecent,
} from '../recent-presets'
import { preset } from '../test-support/preset-samples'

describe('recent canvases', () => {
  function storage(text: string | null = null, fail = false) {
    let value = text
    return () => ({
      getItem: () => value,
      setItem: (_: string, next: string) => {
        if (fail) throw new Error('full')
        value = next
      },
    })
  }

  it('keeps the last eight distinct canvases', () => {
    const s = storage()
    for (let i = 0; i < 10; i++) rememberRecent(preset('p' + i), s)
    rememberRecent(preset('p5'), s)
    expect(readRecent(s).map((p) => p.id)).toEqual([
      'p5',
      'p9',
      'p8',
      'p7',
      'p6',
      'p4',
      'p3',
      'p2',
    ])
    rememberRecent(preset('p5', 'p5', { dpi: 72 }), s)
    expect(readRecent(s).filter((p) => p.id === 'p5')).toHaveLength(2)
  })

  it('follows renamed and deleted presets', () => {
    const s = storage()
    rememberRecent(preset('a'), s)
    rememberRecent(preset('b'), s)
    expect(renameRecent('a', 'Z', s)).toBe(true)
    expect(removeRecent('b', s)).toBe(true)
    expect(readRecent(s).map((p) => p.name)).toEqual(['Z'])
  })

  it('reports a failed write and replaces a damaged list', () => {
    const full = storage(JSON.stringify([preset('a')]), true)
    expect(rememberRecent(preset('b'), full)).toBe(false)
    expect(renameRecent('a', 'Z', full)).toBe(false)
    expect(removeRecent('none', full)).toBe(true)
    const damaged = storage('{')
    expect(readRecent(damaged)).toEqual([])
    expect(rememberRecent(preset('a'), damaged)).toBe(true)
    expect(readRecent(damaged)).toHaveLength(1)
    const blocked = () => {
      throw new Error('blocked')
    }
    expect(readRecent(blocked)).toEqual([])
    expect(rememberRecent(preset('a'), blocked)).toBe(false)
  })
})
