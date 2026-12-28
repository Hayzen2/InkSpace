import { describe, expect, it } from 'vitest'
import { openNow, setup, stroke } from '../../test-support/engine-test-kit'
import { registerImage } from '../../test-support/fake-decoder'
import { validateBaselineDocument } from '../../fixtures/baseline-validate'
import { type DrawingDocument } from '../../document/drawing-document'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'

describe('baseline project compatibility', () => {
  const read = (name: string) =>
    readFileSync(new URL(`../../fixtures/${name}`, import.meta.url))
  // Fresh copies each time, so no test can change another's input.
  const fixture = (): DrawingDocument =>
    JSON.parse(
      strFromU8(unzipSync(read('baseline-v1.inkproj'))['project.json']),
    )
  const pixels = JSON.parse(read('baseline-v1.pixels.json').toString()) as {
    layers: { width: number; height: number; rgba: string }[]
  }

  // The fake decoder returns the pixels the baseline build decoded from
  // each layer image.
  async function openFixture() {
    const doc = fixture()
    doc.layers.forEach((layer, i) => {
      const { width, height, rgba } = pixels.layers[i]
      registerImage(
        layer.png,
        width,
        height,
        new Uint8ClampedArray(Buffer.from(rgba, 'base64')),
      )
    })
    const t = setup()
    expect(await openNow(t, doc)).toBe('opened')
    return { t, doc }
  }

  it('opens the baseline fixture with its ids, metadata and layer properties', async () => {
    const { t, doc } = await openFixture()
    expect(t.engine.activeDocument?.meta()).toMatchObject({
      id: doc.id,
      title: doc.title,
      width: doc.width,
      height: doc.height,
      background: doc.background,
      dpi: doc.dpi,
    })
    expect(t.engine.list()).toEqual(
      // toEqual treats the undefined png as absent, as in list().
      doc.layers.map((layer) => ({
        locked: false,
        blend: 'source-over',
        ...layer,
        png: undefined,
      })),
    )
  })

  it('saves the fixture unchanged: baseline-valid, untouched layer images byte-identical', async () => {
    const { t, doc } = await openFixture()
    const saved = JSON.parse(
      JSON.stringify(t.engine.activeDocument!.serialize()),
    )
    expect(() => validateBaselineDocument(saved)).not.toThrow()
    expect(saved).toEqual(doc)
  })

  it('after a stroke, only the stroked layer image changes', async () => {
    const { t, doc } = await openFixture()
    stroke(t)
    // The stroked layer's image comes from the fake canvas encoder, which no
    // validator accepts; real encodings are checked in the browser specs.
    const saved = t.engine.activeDocument!.serialize()
    expect(saved.layers.map((l, i) => l.png === doc.layers[i].png)).toEqual([
      true,
      true,
      false,
    ])
    expect(saved.layers.map((l) => ({ ...l, png: '' }))).toEqual(
      doc.layers.map((l) => ({ ...l, png: '' })),
    )
  })
})
