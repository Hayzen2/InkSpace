import { describe, expect, it } from 'vitest'
import { validateDocument } from './model'

describe('native project document validation', () => {
  it('rejects unsupported versions', () => {
    expect(() => validateDocument({ version: 999 })).toThrow()
  })
  it('rejects over-limit canvas sizes', () => {
    expect(() =>
      validateDocument({
        version: 1,
        id: 'a',
        title: 'b',
        width: 100000,
        height: 100,
        layers: [
          { id: '1', name: 'Layer', visible: true, opacity: 1, png: '' },
        ],
      }),
    ).toThrow()
  })
})
