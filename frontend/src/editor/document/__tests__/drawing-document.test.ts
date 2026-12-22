import { describe, expect, it } from 'vitest'
import {
  blankDocument,
  denormalizeLayer,
  normalizeLayer,
  validateDocument,
} from '../drawing-document'
import { validateBaselineDocument } from '../../fixtures/baseline-validate'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'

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

describe('new documents', () => {
  it('have one empty layer and only known fields', () => {
    const plain = blankDocument()
    expect(plain).toMatchObject({
      title: 'Untitled illustration',
      width: 1280,
      height: 800,
    })
    const settings = {
      title: 'Print',
      width: 2480,
      height: 3508,
      dpi: 300,
      background: 'transparent',
    } as const
    const doc = blankDocument(settings)
    expect(doc).toEqual({
      version: 1,
      id: expect.any(String),
      ...settings,
      layers: [
        {
          id: expect.any(String),
          name: 'Layer 1',
          visible: true,
          opacity: 1,
          png: '',
        },
      ],
    })
    expect(doc.id).not.toBe(plain.id)
    expect(() => validateDocument(doc)).not.toThrow()
  })
})

describe('project compatibility with the baseline validator', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo='
  const layer = (extra: Record<string, unknown> = {}) => ({
    id: crypto.randomUUID(),
    name: 'Layer',
    visible: true,
    opacity: 1,
    png: '',
    ...extra,
  })
  const doc = (
    extra: Record<string, unknown> = {},
    layers: unknown[] = [layer()],
  ) => ({ ...blankDocument(), layers, ...extra })
  const outcome = (check: (d: unknown) => void, d: unknown) => {
    try {
      check(d)
      return 'accepted'
    } catch (e) {
      return (e as Error).message
    }
  }

  const accepted: [string, unknown][] = [
    ['minimal document without optional fields', doc()],
    ['explicit unlocked layer', doc({}, [layer({ locked: false })])],
    ['locked layer', doc({}, [layer({ locked: true })])],
    ...(['source-over', 'multiply', 'screen', 'overlay'] as const).map(
      (blend): [string, unknown] => [
        `blend ${blend}`,
        doc({}, [layer({ blend })]),
      ],
    ),
    ['PNG data URL layer', doc({}, [layer({ png })])],
    ['very long layer name', doc({}, [layer({ name: 'x'.repeat(500) })])],
    ['opacity 0 and 1', doc({}, [layer({ opacity: 0 }), layer()])],
    ['transparent background', doc({ background: 'transparent' })],
    ['colour background and DPI', doc({ background: '#A0b1C2', dpi: 300 })],
    ['cloud id', doc({ cloudId: 'remote-1' })],
    [
      '40 layers',
      doc(
        {},
        Array.from({ length: 40 }, () => layer()),
      ),
    ],
    ['4096 square', doc({ width: 4096, height: 4096 })],
    ['unknown extra fields', doc({ extra: 1 }, [layer({ extra: true })])],
  ]
  const rejected: [string, unknown][] = [
    ['null', null],
    ['version 2', doc({ version: 2 })],
    ['zero width', doc({ width: 0 })],
    ['fractional height', doc({ height: 10.5 })],
    ['too large', doc({ width: 4097 })],
    ['no layers', doc({}, [])],
    [
      '41 layers',
      doc(
        {},
        Array.from({ length: 41 }, () => layer()),
      ),
    ],
    ['duplicate layer ids', doc({}, [layer({ id: 'a' }), layer({ id: 'a' })])],
    ['unknown blend', doc({}, [layer({ blend: 'darken' })])],
    ['string lock', doc({}, [layer({ locked: 'yes' })])],
    ['opacity above 1', doc({}, [layer({ opacity: 1.5 })])],
    ['JPEG layer', doc({}, [layer({ png: 'data:image/jpeg;base64,AA' })])],
    ['bad background', doc({ background: 'red' })],
    ['zero DPI', doc({ dpi: 0 })],
  ]

  it('accepts every document the baseline validator accepts', () => {
    for (const [name, d] of accepted) {
      expect(outcome(validateBaselineDocument, d), name).toBe('accepted')
      expect(outcome(validateDocument, d), name).toBe('accepted')
    }
  })

  it('rejects exactly what the baseline validator rejects, with the same message', () => {
    for (const [name, d] of rejected) {
      const before = outcome(validateBaselineDocument, d)
      expect(before, name).not.toBe('accepted')
      expect(outcome(validateDocument, d), name).toBe(before)
    }
  })
})

describe('layer normalization', () => {
  const saved = { id: 'l1', name: 'Ink', visible: true, opacity: 0.4, png: '' }

  it('fills in absent lock and blend', () => {
    expect(normalizeLayer(saved)).toEqual({
      ...saved,
      locked: false,
      blend: 'source-over',
    })
  })

  it('keeps explicit lock and blend', () => {
    expect(
      normalizeLayer({ ...saved, locked: true, blend: 'multiply' }),
    ).toMatchObject({ locked: true, blend: 'multiply' })
  })

  it('omits default lock and blend on save', () => {
    const out = denormalizeLayer(normalizeLayer(saved))
    expect(out).toEqual(saved)
    expect('locked' in out).toBe(false)
    expect('blend' in out).toBe(false)
  })

  it('writes non-default lock and blend on save', () => {
    expect(
      denormalizeLayer(
        normalizeLayer({ ...saved, locked: true, blend: 'screen' }),
      ),
    ).toEqual({ ...saved, locked: true, blend: 'screen' })
  })

  it('drops unknown layer fields', () => {
    const out = denormalizeLayer(
      normalizeLayer({ ...saved, extra: 1 } as typeof saved),
    )
    expect('extra' in out).toBe(false)
  })
})

describe('baseline project fixture', () => {
  const read = (name: string) =>
    readFileSync(new URL(`../../fixtures/${name}`, import.meta.url))
  const project = JSON.parse(
    strFromU8(unzipSync(read('baseline-v1.inkproj'))['project.json']),
  )
  const pixels = JSON.parse(read('baseline-v1.pixels.json').toString())

  it('is accepted by the baseline and current validators', () => {
    expect(() => validateBaselineDocument(project)).not.toThrow()
    expect(() => validateDocument(project)).not.toThrow()
  })

  it('keeps ids, metadata and properties after normalize and denormalize', () => {
    const round = project.layers.map(normalizeLayer).map(denormalizeLayer)
    expect(round).toEqual(project.layers)
    expect(project).toMatchObject({
      width: pixels.width,
      height: pixels.height,
      background: 'transparent',
      dpi: 300,
    })
    expect(project.layers.map((l: { id: string }) => l.id)).toEqual(
      pixels.layers.map((l: { id: string }) => l.id),
    )
  })
})
