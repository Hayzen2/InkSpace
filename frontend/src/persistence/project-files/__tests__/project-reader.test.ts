import { readFileSync } from 'node:fs'
import { strToU8 } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import {
  ARCHIVE_LIMITS,
  ProjectFileError,
  packProject,
} from '../project-archive'
import { ReadingStopped } from '../archive-directory'
import { readProject } from '../project-reader'
import {
  archiveOf,
  blobOf,
  brokenArchives,
  brokenImages,
  expandingArchive,
  pngUrl,
  sampleProject,
  withTwoProjects,
  withWrongChecksum,
} from '../../test-support/project-samples'

const always = () => true
const MiB = 1024 * 1024

async function refusal(file: Blob, limits = ARCHIVE_LIMITS) {
  const error = await readProject(file, always, limits).then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(ProjectFileError)
  return (error as ProjectFileError).message
}
const refusalOf = (content: unknown) => refusal(blobOf(archiveOf(content)))
const withLayer = (png: string) => {
  const doc = sampleProject()
  doc.layers[0].png = png
  return doc
}

describe('correct projects', () => {
  it.each(['first-format', 'baseline-v1', 'canvas-creation'])(
    'opens %s without a concern',
    async (name) => {
      const file = readFileSync(
        new URL(`../../../editor/fixtures/${name}.inkproj`, import.meta.url),
      )
      const { document, concerns } = await readProject(blobOf(file), always)
      expect(concerns).toEqual([])
      expect(document.layers.every((l) => l.png)).toBe(true)
    },
  )

  it('reads back exactly what was packed', async () => {
    const doc = sampleProject({
      title: 'Größe 🖌️',
      cloudId: 'remote',
      dpi: 300,
      background: 'transparent',
      layers: [
        { ...sampleProject().layers[0], locked: true, blend: 'screen' },
        { ...sampleProject().layers[0], id: 'two', visible: false, png: '' },
      ],
    })
    const { file } = await packProject(doc)
    expect(await readProject(file, always)).toEqual({
      document: doc,
      concerns: [],
    })
  })

  it('reads an entry stored without compression, next to other entries', async () => {
    const { zipSync } = await import('fflate')
    const file = zipSync(
      {
        'notes.txt': strToU8('hello'),
        'project.json': strToU8(JSON.stringify(sampleProject())),
      },
      { level: 0 },
    )
    const { document } = await readProject(blobOf(file), always)
    expect(document).toEqual(sampleProject())
  })
})

describe('versions', () => {
  it('reports a newer version even when other fields changed', async () => {
    const newer = { version: 2, dpi: 'high', pages: [] }
    expect(await refusalOf(newer)).toMatch(/newer version of Inkspace/)
  })

  it.each([undefined, null, '2', 1.5, 0, -1])(
    'reports version %s as no Inkspace project',
    async (version) => {
      expect(await refusalOf({ ...sampleProject(), version })).toMatch(
        /not a valid Inkspace project/,
      )
    },
  )
})

describe('unknown fields', () => {
  it.each([
    { ...sampleProject(), guides: [1] },
    {
      ...sampleProject(),
      layers: [{ ...sampleProject().layers[0], mask: 'x' }],
    },
  ])('are a concern', async (doc) => {
    const { concerns } = await readProject(blobOf(archiveOf(doc)), always)
    expect(concerns).toEqual(['unknown-fields'])
  })
})

describe('invalid documents', () => {
  const layer = sampleProject().layers[0]
  it.each<[string, unknown, RegExp]>([
    ['no layers', { layers: [] }, /layer count/i],
    ['a size over the limit', { width: 5000 }, /dimensions/i],
    ['an invalid resolution', { dpi: -1 }, /resolution/i],
    ['an invalid background', { background: 'red' }, /background/i],
    ['equal layer ids', { layers: [layer, layer] }, /duplicate/i],
    [
      'too many layers',
      {
        layers: Array.from({ length: 41 }, (_, i) => ({
          ...layer,
          id: `${i}`,
        })),
      },
      /layer count/i,
    ],
    ['an empty id', { id: '' }, /identifier/i],
    ['an empty layer id', { layers: [{ ...layer, id: '' }] }, /identifier/i],
  ])('with %s are refused', async (_, change, reason) => {
    const message = await refusalOf({
      ...sampleProject(),
      ...(change as object),
    })
    expect(message).toMatch(/not a valid Inkspace project/)
    expect(message).toMatch(reason)
  })

  it.each<[string, unknown]>([
    ['invalid UTF-8', new Uint8Array([123, 34, 255, 254, 34, 125])],
    ['invalid JSON', '{"version":1,'],
    ['JSON that is no object', 'null'],
  ])('%s is refused without a technical message', async (_, content) => {
    expect(await refusalOf(content)).toBe(
      'This file is not a valid Inkspace project.',
    )
  })
})

describe('archives', () => {
  const archive = archiveOf(sampleProject())

  it.each(Object.keys(brokenArchives))(
    'one that %s is refused',
    async (name) => {
      const file = blobOf(brokenArchives[name](archive))
      expect(await refusal(file)).toMatch(/project archive/)
    },
  )

  it('without a project or with two is refused', async () => {
    const { zipSync } = await import('fflate')
    const none = zipSync({ 'other.json': strToU8('{}') })
    expect(await refusal(blobOf(none))).toMatch(/not a valid Inkspace project/)
    const two = withTwoProjects(sampleProject(), sampleProject())
    expect(await refusal(blobOf(two))).toMatch(/project archive/)
  })

  it.each([new Uint8Array(0), strToU8('hello'), new Uint8Array(5000)])(
    'something else is refused',
    async (bytes) => {
      expect(await refusal(blobOf(bytes))).toMatch(/project archive/)
    },
  )

  it('a wrong checksum alone is a concern', async () => {
    const file = blobOf(withWrongChecksum(archive))
    const { document, concerns } = await readProject(file, always)
    expect(concerns).toEqual(['damaged'])
    expect(document).toEqual(sampleProject())
  })

  it('a wrong checksum with another fault is refused', async () => {
    const doc = withLayer(brokenImages['a flipped bit'](24, 16))
    const file = blobOf(withWrongChecksum(archiveOf(doc)))
    expect(await refusal(file)).toMatch(/Could not decode a raster layer/)
  })
})

describe('limits', () => {
  it('refuses a large file before reading it', async () => {
    const file = blobOf(archiveOf(sampleProject()))
    const read = vi.spyOn(file, 'slice')
    const limits = { archiveBytes: 100, entryBytes: MiB }
    expect(await refusal(file, limits)).toMatch(/larger than/)
    expect(read).not.toHaveBeenCalled()
  })

  it('refuses an entry that declares too much', async () => {
    const limits = { archiveBytes: MiB, entryBytes: MiB }
    expect(await refusal(blobOf(expandingArchive(2)), limits)).toMatch(
      /larger than/,
    )
  })

  it('accepts a project exactly at both limits', async () => {
    const doc = sampleProject()
    const file = blobOf(archiveOf(doc))
    const entryBytes = JSON.stringify(doc).length
    const at = { archiveBytes: file.size, entryBytes }
    await expect(readProject(file, always, at)).resolves.toBeTruthy()
    const below = { archiveBytes: file.size, entryBytes: entryBytes - 1 }
    expect(await refusal(file, below)).toMatch(/larger than/)
  })
})

describe('layer images', () => {
  it.each(Object.keys(brokenImages))('%s is refused', async (name) => {
    expect(await refusalOf(withLayer(brokenImages[name](24, 16)))).toMatch(
      /^Could not decode a raster layer/,
    )
  })

  it('a layer of another size than the canvas is refused', async () => {
    expect(await refusalOf(withLayer(pngUrl(16, 24)))).toMatch(
      /^Could not decode a raster layer/,
    )
  })
})

describe('order and cancelling', () => {
  it('checks the document before its images', async () => {
    const doc = { ...withLayer('data:image/png;base64,AAAA'), width: 0 }
    expect(await refusalOf(doc)).toMatch(/dimensions/i)
  })

  it.each([0, 1, 2])(
    'stops at check %d when the request is no longer current',
    async (allowed) => {
      const file = blobOf(archiveOf(sampleProject()))
      let checks = 0
      await expect(
        readProject(file, () => checks++ < allowed),
      ).rejects.toBeInstanceOf(ReadingStopped)
    },
  )
})
