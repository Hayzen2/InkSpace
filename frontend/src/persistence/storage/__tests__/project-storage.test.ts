import { beforeEach, describe, expect, it, vi } from 'vitest'
import { moveEarlierProject, recoverEarlierProject } from '../earlier-projects'
import { readProject } from '../../project-files/project-reader'
import { renamedContent, storage, type Seen } from '../project-storage'
import { resetDatabase, stores } from '../../test-support/memory-database'
import {
  archiveOf,
  blobOf,
  pngUrl,
  withWrongChecksum,
} from '../../test-support/project-samples'

vi.mock(
  '../project-database',
  () => import('../../test-support/memory-database'),
)
const announced = vi.hoisted(() => [] as string[])
vi.mock('../project-changes', () => ({
  announceChange: (id: string) => announced.push(id),
}))

const NOW = Date.UTC(2026, 0, 2)
const image = pngUrl(4, 3)
const file = (changes: object = {}) =>
  archiveOf({
    version: 1,
    id: 'a',
    cloudId: 'cloud',
    title: 'Study',
    width: 4,
    height: 3,
    background: '#ffffff',
    layers: [
      { id: 'l', name: 'Layer 1', visible: true, opacity: 1, png: image },
    ],
    ...changes,
  })
const bytes = (id: string) =>
  new Uint8Array(stores.files.rows.get(id)!.file as ArrayBuffer)
const entry = (id: string) => stores.entries.rows.get(id)
const both = (id: string) =>
  structuredClone([entry(id), stores.files.rows.get(id)])

const seen: Seen = { id: 'a', revision: 'first' }
const stale: Seen = { id: 'a', revision: 'older' }
function store(changes: object = {}, data = file()) {
  stores.entries.rows.set('a', {
    id: 'a',
    revision: 'first',
    title: 'Study',
    updatedAt: 5,
    preview: 'old picture',
    width: 4,
    height: 3,
    ...changes,
  })
  stores.files.rows.set('a', { id: 'a', file: data.buffer })
}
const content = (changes: object = {}) => ({
  id: 'a',
  title: 'Saved',
  width: 4,
  height: 3,
  preview: 'new picture',
  file: file({ title: 'Saved' }).slice().buffer,
  ...changes,
})

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  resetDatabase()
  announced.length = 0
  return () => vi.useRealTimers()
})

describe('entry', () => {
  it('returns one project without its file, or null', async () => {
    store()
    const get = vi.spyOn(stores.files, 'get')
    expect(await storage.entry('a')).toEqual(entry('a'))
    expect(await storage.entry('none')).toBeNull()
    expect(get).not.toHaveBeenCalled()
  })

  it('treats a damaged record as missing, like the list does', async () => {
    store({ revision: undefined })
    expect(await storage.entry('a')).toBeNull()
    expect(await storage.list()).toEqual([])
  })
})

describe('copy', () => {
  it('has the same bytes, picture and size under an identity of its own', async () => {
    store()
    const before = both('a')
    const copy = (await storage.copy('a', (title) => title + ' copy'))!
    expect(copy).toEqual({
      id: expect.any(String),
      revision: expect.any(String),
      title: 'Study copy',
      updatedAt: NOW,
      preview: 'old picture',
      width: 4,
      height: 3,
    })
    expect(copy.id).not.toBe('a')
    expect(copy.revision).not.toBe('first')
    expect(entry(copy.id)).toEqual(copy)
    expect(bytes(copy.id)).toEqual(file())
    expect(both('a')).toEqual(before)
    expect(announced).toEqual([copy.id])
  })

  it('takes name and picture from storage and leaves unknown fields behind', async () => {
    store({ title: 'Now', preview: undefined, cloudId: 'later link' })
    const copy = (await storage.copy('a', (title) => title + '!'))!
    expect(copy).not.toHaveProperty('cloudId')
    expect(copy).toMatchObject({ title: 'Now!', width: 4 })
  })

  it('copies a file it cannot read', async () => {
    store({}, new Uint8Array([1, 2, 3]))
    const copy = (await storage.copy('a', (title) => title))!
    expect([...bytes(copy.id)]).toEqual([1, 2, 3])
  })

  it('copies nothing when the project is gone', async () => {
    expect(await storage.copy('a', (title) => title)).toBeNull()
    expect(stores.entries.rows.size).toBe(0)
    expect(announced).toEqual([])
  })

  it('never replaces a project', async () => {
    store()
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(
      'a' as ReturnType<typeof crypto.randomUUID>,
    )
    const before = both('a')
    await expect(storage.copy('a', (title) => title)).rejects.toThrow(
      'could not be stored',
    )
    vi.restoreAllMocks()
    expect(both('a')).toEqual(before)
  })
})

describe('replaceThumbnail', () => {
  it('changes only the picture and keeps fields it does not know', async () => {
    store({ later: 1 })
    const before = structuredClone(entry('a'))
    const [, stored] = both('a')
    expect(await storage.replaceThumbnail(seen, 'better')).toEqual(entry('a'))
    expect(entry('a')).toEqual({ ...before, preview: 'better' })
    expect(both('a')[1]).toEqual(stored)
    expect(announced).toEqual(['a'])
  })

  it('does nothing when the project was changed or deleted', async () => {
    store()
    const before = both('a')
    expect(await storage.replaceThumbnail(stale, 'better')).toBeNull()
    expect(both('a')).toEqual(before)
    resetDatabase()
    expect(await storage.replaceThumbnail(seen, 'better')).toBeNull()
    expect(stores.entries.rows.size).toBe(0)
    expect(announced).toEqual([])
  })
})

describe('renaming', () => {
  const rename = async (title: string) => {
    const stored = (await storage.read('a'))!
    return renamedContent(stored, title, () => true)
  }

  it('changes the name in the entry and the file, and nothing else', async () => {
    store({}, file({ later: 1 }))
    const result = await storage.save(await rename('New'), seen, {
      keepThumbnail: true,
    })
    expect(result).toMatchObject({
      kind: 'stored',
      entry: { title: 'New', updatedAt: NOW, preview: 'old picture' },
    })
    const { document } = await readProject(blobOf(bytes('a')), () => true)
    const { document: before } = await readProject(
      blobOf(file({ later: 1 })),
      () => true,
    )
    expect(document).toEqual({ ...before, title: 'New' })
  })

  it('keeps a picture that was replaced after the rename was prepared', async () => {
    store()
    const prepared = await rename('New')
    await storage.replaceThumbnail(seen, 'repaired')
    await storage.save(prepared, seen, { keepThumbnail: true })
    expect(entry('a')).toMatchObject({ title: 'New', preview: 'repaired' })
  })

  it('refuses a damaged project', async () => {
    store({}, withWrongChecksum(file()))
    await expect(rename('New')).rejects.toThrow(
      'damaged, so it was not renamed',
    )
  })

  it('uses the stored identity when the file names another project', async () => {
    store({}, file({ id: 'original', title: 'Original' }))
    const prepared = await rename('New')
    expect(prepared.id).toBe('a')
    const { document } = await readProject(
      blobOf(new Uint8Array(prepared.file)),
      () => true,
    )
    expect(document).toMatchObject({ id: 'a', title: 'New' })
    expect(document.cloudId).toBeUndefined()
  })
})

it('announces a stored save and deletion, but no refusal', async () => {
  store()
  expect((await storage.save(content(), stale)).kind).toBe('refused')
  expect((await storage.remove(stale)).kind).toBe('refused')
  expect(announced).toEqual([])
  const saved = await storage.save(content(), seen)
  expect(announced).toEqual(['a'])
  if (saved.kind === 'stored') await storage.remove(saved.entry)
  expect(announced).toEqual(['a', 'a'])
})

it('changes nothing in a newer database', async () => {
  resetDatabase({ newer: true })
  store()
  const before = both('a')
  for (const attempt of [
    () => storage.copy('a', (title) => title),
    () => storage.replaceThumbnail(seen, 'better'),
    () => storage.save(content(), seen),
    () => storage.remove(seen),
  ])
    await expect(attempt()).rejects.toThrow('updated in another tab')
  expect(both('a')).toEqual(before)
  expect(announced).toEqual([])
})

describe('the date', () => {
  const earlier = { id: 'e', title: 'Early', updatedAt: 7, file: file().buffer }

  it.each<[string, () => Promise<unknown>, string, number]>([
    ['is new after a save', () => storage.save(content(), seen), 'a', NOW],
    [
      'stays after a new picture',
      () => storage.replaceThumbnail(seen, 'better'),
      'a',
      5,
    ],
    [
      'of the original stays after copying',
      () => storage.copy('a', (title) => title),
      'a',
      5,
    ],
    ['stays after a move', () => moveEarlierProject('e'), 'e', 7],
  ])('%s', async (_name, act, id, expected) => {
    store()
    stores.projects.rows.set('e', earlier)
    await act()
    expect(entry(id)!.updatedAt).toBe(expected)
  })

  it('stays in a recovered project, which is announced like a moved one', async () => {
    stores.projects.rows.set('e', earlier)
    const moved = await moveEarlierProject('e')
    expect(await moveEarlierProject('e')).toBeNull()
    stores.projects.rows.set('e', earlier)
    const recovered = await recoverEarlierProject('e')
    expect(recovered!.updatedAt).toBe(7)
    expect(announced).toEqual([moved!.id, recovered!.id])
  })
})
