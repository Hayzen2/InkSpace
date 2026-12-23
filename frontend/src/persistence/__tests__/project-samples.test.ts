// Shows that the damaged samples really are damaged, by what an unchecked reader
// does with them.
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync, unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { validateBaselineDocument } from '../../editor/fixtures/baseline-validate'
import {
  archiveOf,
  brokenArchives,
  expandingArchive,
  imagesWithWrongPixels,
  pixelRows,
  pngUrl,
  sampleProject,
  withTwoProjects,
  withWrongChecksum,
} from '../test-support/project-samples'

const unzip = (bytes: Uint8Array) => unzipSync(bytes)['project.json']
const archive = archiveOf(sampleProject())

describe('files of earlier builds', () => {
  it.each(['first-format', 'baseline-v1', 'canvas-creation'])(
    '%s is a valid project',
    (name) => {
      const file = readFileSync(
        new URL(`../../editor/fixtures/${name}.inkproj`, import.meta.url),
      )
      const doc: unknown = JSON.parse(strFromU8(unzip(file)))
      expect(() => validateBaselineDocument(doc)).not.toThrow()
    },
  )
})

describe('damaged archives', () => {
  it.each([
    'is cut in the compressed data',
    'has no end record',
    'has a directory outside the file',
    'has an entry outside the file',
    'uses an unknown compression',
  ])('an archive that %s breaks the library', (name) => {
    expect(() => unzip(brokenArchives[name](archive)).length).toThrow()
  })

  it.each([
    'declares too many bytes',
    'is encrypted',
    'has another name in the local header',
  ])('an archive that %s is read without complaint', (name) => {
    expect(unzip(brokenArchives[name](archive))).toEqual(unzip(archive))
  })

  it('a wrong checksum is read without complaint', () => {
    const changed = withWrongChecksum(archive)
    expect(changed).not.toEqual(archive)
    expect(unzip(changed)).toEqual(unzip(archive))
  })

  it('an archive that declares too few bytes is cut silently', () => {
    const cut = brokenArchives['declares too few bytes'](archive)
    expect(unzip(cut)).toHaveLength(100)
  })

  it('the last of two projects wins', () => {
    const both = withTwoProjects({ title: 'first' }, { title: 'second' })
    expect(strFromU8(unzip(both))).toContain('second')
  })

  it('a small archive expands to megabytes', () => {
    const small = expandingArchive(8)
    expect(small.length).toBeLessThan(64 * 1024)
    expect(unzip(small)).toHaveLength(8 * 1024 * 1024)
  })
})

describe('layer images with wrong pixel data', () => {
  const pixelData = (image: string) => {
    const file = Buffer.from(image.split(',')[1], 'base64')
    // Signature, header chunk and the start of the data chunk have a fixed size.
    const length = file.readUInt32BE(33)
    return new Uint8Array(file.subarray(41, 41 + length))
  }
  const expected = pixelRows(24, 16)

  it('a correct image holds exactly its rows', () => {
    expect(unzlibSync(pixelData(pngUrl(24, 16)))).toEqual(expected)
  })

  it.each(Object.keys(imagesWithWrongPixels))('%s differs', (name) => {
    const data = pixelData(imagesWithWrongPixels[name](24, 16))
    let rows: Uint8Array | null = null
    try {
      rows = unzlibSync(data)
    } catch {
      // Broken streams end here.
    }
    if (name === 'a wrong checksum of the pixels') {
      expect(rows).toEqual(expected)
      expect(data).not.toEqual(pixelData(pngUrl(24, 16)))
    } else expect(rows).not.toEqual(expected)
  })
})
