import { describe, expect, it } from 'vitest'
import type { Preset, PresetSettings } from '../../canvas-dimensions'
import {
  MAX_PRESETS,
  earlierPresets,
  planChange,
  readRecent,
  rememberRecent,
  removeRecent,
  renameRecent,
  savedPresets,
  type PresetChange,
  type PresetRow,
} from '../preset-changes'

const size: PresetSettings = {
  width: 606,
  height: 800,
  unit: 'px',
  dpi: 96,
  background: 'transparent',
}
const preset = (
  id: string,
  name = id,
  change: Partial<Preset> = {},
): Preset => ({
  id,
  name,
  category: 'Illustration',
  ...size,
  ...change,
})
const stored = (...values: unknown[]): PresetRow[] =>
  values.map((value, i) => ({ key: i + 1, position: i, value }))
const add = (name: string, id = 'new'): PresetChange => ({
  kind: 'add',
  id,
  name,
  settings: size,
  category: 'Print',
})
// Applies a plan the way the database does.
function apply(rows: PresetRow[], change: PresetChange) {
  const plan = planChange(rows, change)
  if (!plan.ok) return { plan, rows }
  let next = rows
  if (plan.preset) {
    const row = { ...plan.put, key: plan.put.key ?? 99 }
    next = [...rows.filter((r) => r.key !== row.key), row]
  } else next = rows.filter((r) => r.key !== plan.remove)
  return { plan, rows: next.sort((a, b) => a.position - b.position) }
}
const names = (rows: PresetRow[]) => savedPresets(rows).map((p) => p.name)

// Exactly what the version before the preset database wrote.
const EARLIER =
  '[{"id":"0b6e1f0e-6a4f-4c43-9d0a-0d6f5c0a7a11","name":"Ink page","category":"Illustration","width":606,"height":800,"unit":"px","dpi":96,"background":"transparent"},{"id":"5a7be1c2-52cc-4f0c-8f6d-61c2e4b1f001","name":"Big print","category":"Print","width":297,"height":420,"unit":"mm","dpi":600,"background":"#ffffff"}]'

describe('reading presets', () => {
  it('reads presets of the earlier version, oversized ones included', () => {
    const { values, damaged } = earlierPresets(EARLIER)
    expect(damaged).toBe(false)
    expect(savedPresets(stored(...values))).toEqual(JSON.parse(EARLIER))
  })

  it('hides entries it cannot read and never writes them', () => {
    const strange = [
      preset('newer', 'Newer', { v: 2 } as never),
      preset('unit', 'Unit', { unit: 'pt' as never }),
      preset('side', 'Side', { heightUnit: 'pt' as never }),
      preset('nan', 'NaN', { width: null as never }),
      preset('a', 'Repeated id'),
      null,
      'text',
    ]
    const rows = stored(preset('a', 'A'), ...strange, preset('b', 'B'))
    expect(names(rows)).toEqual(['A', 'B'])
    let next = rows
    for (const change of [
      add('C'),
      { kind: 'rename', seen: preset('a', 'A'), name: 'D' },
      { kind: 'remove', seen: preset('b', 'B') },
    ] as PresetChange[])
      next = apply(next, change).rows
    expect(names(next)).toEqual(['C', 'D'])
    expect(next.slice(2)).toEqual(rows.slice(1, 8))
  })

  it('shows an unknown category as Custom', () => {
    const [p] = savedPresets(
      stored(preset('a', 'A', { category: 'Later' as never })),
    )
    expect(p.category).toBe('Custom')
  })
})

describe('changing presets', () => {
  const a = preset('a', 'A')
  const b = preset('b', 'B')
  const bigger = { ...size, width: 900 }

  it('puts new presets first and keeps order and id otherwise', () => {
    let { rows } = apply(stored(a, b), add('C', 'c'))
    expect(names(rows)).toEqual(['C', 'A', 'B'])
    rows = apply(rows, { kind: 'rename', seen: a, name: 'Z' }).rows
    rows = apply(rows, { kind: 'update', seen: b, settings: bigger }).rows
    expect(savedPresets(rows).map((p) => [p.id, p.name, p.width])).toEqual([
      ['c', 'C', 606],
      ['a', 'Z', 606],
      ['b', 'B', 900],
    ])
  })

  it('stores entered sizes, side units and the shown unit exactly', () => {
    const settings: PresetSettings = {
      width: 0.3,
      height: 8,
      unit: 'mm',
      heightUnit: 'in',
      view: 'cm',
      dpi: 72.05,
      background: '#123456',
    }
    const { rows } = apply(stored(a), { kind: 'update', seen: a, settings })
    expect(savedPresets(rows)[0]).toMatchObject(settings)
    const back = apply(rows, {
      kind: 'update',
      seen: savedPresets(rows)[0],
      settings: size,
    }).rows
    expect(back[0].value).toEqual(a)
  })

  it('keeps fields it does not know', () => {
    const { rows } = apply(stored({ ...a, note: 'x' }), {
      kind: 'rename',
      seen: a,
      name: 'Z',
    })
    expect(rows[0].value).toMatchObject({ note: 'x', name: 'Z' })
  })

  it.each<[string, Preset[], PresetChange, string]>([
    ['same name', [a], add(' a '), 'duplicate'],
    [
      'rename onto a used name',
      [a, b],
      { kind: 'rename', seen: a, name: 'b' },
      'duplicate',
    ],
    [
      'two renames',
      [preset('a', 'Other')],
      { kind: 'rename', seen: a, name: 'Z' },
      'changed',
    ],
    [
      'two updates',
      [{ ...a, dpi: 72 }],
      { kind: 'update', seen: a, settings: bigger },
      'changed',
    ],
    [
      'rename a deleted preset',
      [b],
      { kind: 'rename', seen: a, name: 'Z' },
      'missing',
    ],
    [
      'update a deleted preset',
      [b],
      { kind: 'update', seen: a, settings: bigger },
      'missing',
    ],
    [
      'delete a renamed preset',
      [preset('a', 'Other')],
      { kind: 'remove', seen: a },
      'changed',
    ],
    [
      'delete an updated preset',
      [{ ...a, dpi: 72 }],
      { kind: 'remove', seen: a },
      'changed',
    ],
    ['empty name', [a], add('  '), 'name'],
    ['long name', [a], add('x'.repeat(49)), 'name'],
  ])('refuses %s', (_, presets, change, reason) => {
    const rows = stored(...presets)
    expect(planChange(rows, change)).toEqual({ ok: false, reason })
  })

  it('applies a rename and an update made in two tabs', () => {
    let { rows } = apply(stored(a), { kind: 'rename', seen: a, name: 'Z' })
    rows = apply(rows, { kind: 'update', seen: a, settings: bigger }).rows
    expect(savedPresets(rows)[0]).toMatchObject({ name: 'Z', width: 900 })
  })

  it('treats deleting twice as done', () => {
    expect(planChange(stored(b), { kind: 'remove', seen: a })).toEqual({
      ok: true,
      preset: null,
      remove: null,
    })
  })

  it('cleans names and compares them without case or composition', () => {
    const { rows } = apply(stored(a), add('  Café   page '))
    expect(names(rows)[0]).toBe('Café page')
    expect(planChange(rows, add('CAFE\u0301 page'))).toMatchObject({
      reason: 'duplicate',
    })
    expect(planChange(rows, add('x'.repeat(48))).ok).toBe(true)
    // Changing only the case of its own name is allowed.
    expect(planChange(rows, { kind: 'rename', seen: a, name: 'a' }).ok).toBe(
      true,
    )
  })

  it('stops at the limit without removing anything', () => {
    const full = stored(
      ...Array.from({ length: MAX_PRESETS }, (_, i) => preset('p' + i)),
    )
    expect(planChange(full, add('One more'))).toEqual({
      ok: false,
      reason: 'limit',
    })
  })
})

describe('presets of an earlier version', () => {
  it('keeps every entry of a list', () => {
    expect(earlierPresets('[1,{"v":2},null]')).toEqual({
      values: [1, { v: 2 }, null],
      damaged: false,
    })
    expect(earlierPresets(null)).toEqual({ values: [], damaged: false })
  })
  it.each([EARLIER.slice(0, -5), '{"a":1}', 'null', ''])(
    'reports %j as damaged',
    (text) =>
      expect(earlierPresets(text)).toEqual({ values: [], damaged: true }),
  )
})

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
