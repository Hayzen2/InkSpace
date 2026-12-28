import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, type ShallowRef } from 'vue'
import type { ProjectEntry } from '../../../../persistence/storage/project-storage'

type Request = {
  kind: 'list' | 'entry'
  resolve(answer: unknown): void
  reject(error: Error): void
}
type Stored = { entry: ProjectEntry; mark: number }

// Storage answers only when a test says so.
const browser = vi.hoisted(() => ({
  requests: [] as Request[],
  changeElsewhere: (() => {}) as (id: string) => void,
  lastStored: null as unknown,
}))
vi.mock('../../../../persistence/storage/earlier-projects', () => ({
  findEarlierProjects: async () => ({ waiting: [], late: [] }),
}))
vi.mock('../../../../persistence/storage/library-startup-marks', () => ({
  markStartup() {},
  restartStartupMarks() {},
}))
vi.mock('../../../../persistence/storage/project-changes', () => ({
  onChangeElsewhere: (listener: (id: string) => void) =>
    (browser.changeElsewhere = listener),
}))
vi.mock('../../../../persistence/storage/project-database', () => ({
  isNewerDatabase: () => false,
  onDatabaseBlocked() {},
}))
vi.mock('../../../../persistence/storage/project-storage', () => {
  const ask = (kind: Request['kind']) => () =>
    new Promise((resolve, reject) =>
      browser.requests.push({ kind, resolve, reject }),
    )
  return { storage: { list: ask('list'), entry: ask('entry') } }
})
vi.mock('../../../../services', () => ({
  services: { projects: { list: async () => [] } },
}))
vi.mock('../../../../session/studio-session', async () => {
  const { shallowRef } = await import('vue')
  browser.lastStored = shallowRef()
  return { lastStored: browser.lastStored }
})

const settled = () => new Promise((resolve) => setTimeout(resolve))
const project = (id: string): ProjectEntry => ({
  id,
  title: id,
  updatedAt: 1,
  revision: 'r1',
})

// A library that was read and is empty.
async function openEmptyLibrary() {
  vi.resetModules()
  browser.requests.length = 0
  vi.stubGlobal('document', { hidden: false, addEventListener() {} })
  const { useLibrary } = await import('../use-library')
  const { projectNews } =
    await import('../../../../session/project-changes/project-news')
  const shown = ref(true)
  const scope = effectScope()
  const library = scope.run(() =>
    useLibrary(
      () => '',
      () => shown.value,
    ),
  )!
  const t = {
    // What the page says.
    says: () =>
      library.wait.value ??
      (library.error.value ||
        (library.items.value.length ? 'projects' : 'empty')),
    async visit() {
      shown.value = true
      void library.refresh()
      await settled()
    },
    leave: () => (shown.value = false),
    asked: () => browser.requests.map(({ kind }) => kind),
    close: () => scope.stop(),
    titles: () => library.items.value.map((item) => item.title),
    async answer(kind: Request['kind'], answer: unknown) {
      const at = browser.requests.findIndex((r) => r.kind === kind)
      expect(at).not.toBe(-1)
      const [request] = browser.requests.splice(at, 1)
      if (answer instanceof Error) request.reject(answer)
      else request.resolve(answer)
      await settled()
    },
    async changeElsewhere(id: string) {
      browser.changeElsewhere(id)
      await settled()
    },
    // Resolves the save of a new project when the returned function is called.
    startSave(id: string) {
      const mark = projectNews.start()
      return async () => {
        const lastStored = browser.lastStored as ShallowRef<Stored>
        lastStored.value = { entry: project(id), mark }
        await settled()
      }
    },
    async readAgain(id: string) {
      library.readAgain(id)
      await settled()
    },
    async deleteHere(id: string) {
      library.applyDeletion(id)
      await settled()
    },
  }
  await t.visit()
  await t.answer('list', [])
  expect(t.says()).toBe('empty')
  return t
}

let t: Awaited<ReturnType<typeof openEmptyLibrary>>
beforeEach(async () => {
  t = await openEmptyLibrary()
})
afterEach(() => t.close())

describe('a library with an unread change is not called empty while storage is silent', () => {
  it('when a save was confirmed after the list, in the studio', async () => {
    await t.visit()
    const confirm = t.startSave('a')
    t.leave()
    await t.answer('list', [])
    await confirm()
    await t.visit()
    expect(t.says()).toBe('opening')
    await t.answer('list', [project('a')])
    expect(t.says()).toBe('projects')
  })

  it('when a save was confirmed after the list, in the library', async () => {
    await t.visit()
    const confirm = t.startSave('a')
    t.leave()
    await t.answer('list', [])
    await t.visit()
    await confirm()
    expect(t.says()).toBe('opening')
  })

  it('when another tab stored a project, also on the next visit', async () => {
    await t.changeElsewhere('a')
    expect(t.says()).toBe('opening')
    t.leave()
    await t.visit()
    expect(t.says()).toBe('opening')
  })

  it('when another tab stored a project while the list was read', async () => {
    await t.visit()
    await t.changeElsewhere('a')
    await t.answer('list', [])
    expect(t.says()).toBe('opening')
  })
})

it('reads an empty library once more, however many projects changed meanwhile', async () => {
  for (const id of ['a', 'b', 'c', 'd']) await t.changeElsewhere(id)
  expect(t.asked()).toEqual(['list'])
  // The list was read before the last changes.
  await t.answer('list', [])
  expect(t.says()).toBe('opening')
  expect(t.asked()).toEqual(['list'])
  await t.answer('list', [project('d')])
  expect(t.titles()).toEqual(['d'])
  expect(t.asked()).toEqual([])
})

it('a failed read is reported, and the next visit tries again', async () => {
  await t.changeElsewhere('a')
  await t.answer('list', new Error('Unreadable'))
  expect(t.says()).toBe('Unreadable')
  t.leave()
  await t.visit()
  expect(t.says()).toBe('opening')
})

it('is called empty again once the list was read', async () => {
  t.leave()
  await t.changeElsewhere('a')
  await t.visit()
  expect(t.says()).toBe('opening')
  await t.answer('list', [])
  expect(t.says()).toBe('empty')
})

describe('a library with projects', () => {
  beforeEach(async () => {
    await t.visit()
    await t.answer('list', [project('a')])
  })

  it('stays as it is until a change of another tab was read', async () => {
    await t.changeElsewhere('b')
    expect(t.says()).toBe('projects')
    await t.answer('entry', project('b'))
    expect(t.titles().sort()).toEqual(['a', 'b'])
  })

  it('reads a project again that changed while the list was read', async () => {
    await t.visit()
    await t.changeElsewhere('b')
    await t.answer('list', [project('a')])
    await t.answer('entry', project('b'))
    expect(t.titles().sort()).toEqual(['a', 'b'])
  })

  it('reads a project that had to wait for the list', async () => {
    await t.visit()
    await t.readAgain('a')
    await t.answer('list', [project('a')])
    await t.answer('entry', { ...project('a'), title: 'Renamed' })
    expect(t.titles()).toEqual(['Renamed'])
  })

  describe('is not called empty when its last project goes and another was not read', () => {
    it('because the storage went silent between the two reads', async () => {
      await t.changeElsewhere('a')
      await t.changeElsewhere('b')
      await t.answer('entry', null)
      expect(t.says()).toBe('opening')
      await t.answer('list', [project('b')])
      expect(t.titles()).toEqual(['b'])
    })

    it('because its read failed', async () => {
      await t.changeElsewhere('b')
      await t.answer('entry', new Error('Unreadable'))
      await t.deleteHere('a')
      expect(t.says()).toBe('opening')
      await t.answer('list', [project('b')])
      expect(t.titles()).toEqual(['b'])
    })

    it('because the list is still being read', async () => {
      await t.changeElsewhere('b')
      await t.answer('entry', new Error('Unreadable'))
      await t.visit()
      await t.deleteHere('a')
      expect(t.says()).toBe('opening')
      // The list was read before the deletion.
      await t.answer('list', [project('a'), project('b')])
      expect(t.titles()).toEqual(['b'])
    })
  })

  it('is empty at once when its last project is deleted and nothing is unread', async () => {
    await t.deleteHere('a')
    expect(t.says()).toBe('empty')
  })
})
