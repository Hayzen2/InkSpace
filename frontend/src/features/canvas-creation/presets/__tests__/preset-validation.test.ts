import { describe, expect, it } from 'vitest'
import { earlierPresets } from '../preset-validation'
import { EARLIER_LIST } from '../test-support/preset-samples'

describe('presets of an earlier version', () => {
  it('keeps every entry of a list', () => {
    expect(earlierPresets('[1,{"v":2},null]')).toEqual({
      values: [1, { v: 2 }, null],
      damaged: false,
    })
    expect(earlierPresets(null)).toEqual({ values: [], damaged: false })
  })
  it.each([EARLIER_LIST.slice(0, -5), '{"a":1}', 'null', ''])(
    'reports %j as damaged',
    (text) =>
      expect(earlierPresets(text)).toEqual({ values: [], damaged: true }),
  )
})
