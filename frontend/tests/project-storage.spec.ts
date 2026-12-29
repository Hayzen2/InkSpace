// Projects in browser storage: the move from earlier versions, several tabs, and
// storage that fails or does not answer.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  archiveOf,
  pngUrl,
} from '../src/persistence/test-support/project-samples'
import { holdImage, holdNextRead } from './test-support/library-probes'
import { notSavedQuestion } from './test-support/open-documents'
import {
  createEarlierDatabase,
  databaseContent,
  holdProjectChanges,
  saveAsEarlierVersion,
  storeProject,
  storedProjects,
  watchProjectRequests,
  type EarlierRow,
} from './test-support/project-database'
import {
  button,
  bytesOf,
  canvas,
  card,
  chooseFile,
  confirmDelete,
  contentOf,
  dialog,
  downloadFrom,
  draw,
  isSaved,
  keepProject,
  manage,
  menu,
  openLibrary,
  openProject,
  strokes,
  startDrawing,
  status,
  title,
} from './test-support/studio-actions'

const errors: string[] = []
test.beforeEach(({ context }) => {
  errors.length = 0
  context.on('weberror', (e) => errors.push(e.error().message))
})
test.afterEach(() => expect(errors).toEqual([]))

const UNTITLED = 'Untitled illustration'
const CONFLICT = 'Changed in another tab'
const DELETED = 'Project deleted'

function project(id: string, name: string) {
  return archiveOf({
    version: 1,
    id,
    cloudId: 'cloud-' + id,
    title: name,
    width: 40,
    height: 30,
    background: '#ffffff',
    layers: [
      {
        id: 'layer',
        name: 'Layer 1',
        visible: true,
        opacity: 1,
        png: pngUrl(40, 30),
      },
    ],
  })
}
const earlier = (id: string, name: string, updatedAt = 1): EarlierRow => ({
  id,
  title: name,
  updatedAt,
  file: [...project(id, name)],
  preview: pngUrl(40, 30),
  width: 40,
  height: 30,
})

// A page of the app's origin that does not run the app.
async function outside(context: BrowserContext) {
  const page = await context.newPage()
  await page.goto('/ink.svg')
  return page
}
async function secondTab(context: BrowserContext, name = UNTITLED) {
  const page = await context.newPage()
  await openProject(page, name)
  return page
}
const startupMarks = (p: Page) =>
  p.evaluate(() =>
    performance
      .getEntriesByType('mark')
      .map((mark) => mark.name)
      .filter((name) => name.startsWith('inkspace:')),
  )
const row = async (p: Page, name: string) =>
  (await storedProjects(p)).find((r) => r.title === name)

test.describe('projects of earlier versions', () => {
  test('are moved with identical bytes and open, also without a preview or unreadable', async ({
    page: p,
    context,
    browserName,
  }) => {
    const rows: EarlierRow[] = [
      // WebKit cannot store Blobs in a test profile.
      { ...earlier('a', 'As a Blob', 3), blob: browserName !== 'webkit' },
      {
        id: 'b',
        title: 'No preview',
        updatedAt: 2,
        file: earlier('b', '').file,
      },
      { id: 'c', title: 'Unreadable', updatedAt: 1, file: [1, 2, 3] },
    ]
    const tool = await outside(context)
    await createEarlierDatabase(tool, rows)
    await openLibrary(p)
    await expect(p.getByRole('article').locator('strong')).toHaveText([
      'As a Blob',
      'No preview',
      'Unreadable',
    ])
    const after = await databaseContent(tool)
    expect(after.projects).toEqual([])
    expect(after.moved.sort()).toEqual(['a', 'b', 'c'])
    expect(after.version).toBe(20)
    for (const { id, file } of rows)
      expect(after.files.find((f) => f.id === id)!.file).toEqual(file)

    await card(p, 'As a Blob').getByRole('button').first().click()
    await expect(canvas(p)).toHaveAttribute('width', '40')
    // Repeating changes nothing.
    await openLibrary(p)
    await expect(p.getByRole('article')).toHaveCount(3)
    expect(await databaseContent(tool)).toEqual(after)

    await card(p, 'Unreadable').getByRole('button').first().click()
    await expect(p.getByText('You can still export it')).toBeVisible()
    await manage(p, 'Unreadable')
    const file = await downloadFrom(p, () => button(p, 'Export').click())
    expect([...(await bytesOf(file))]).toEqual([1, 2, 3])
  })

  test('an interrupted move keeps the project listed, and it moves later', async ({
    page: p,
    context,
  }) => {
    const tool = await outside(context)
    const stuck = earlier('b', 'Does not fit')
    await createEarlierDatabase(tool, [earlier('a', 'Fits'), stuck])
    await p.addInitScript(() => {
      const add = IDBObjectStore.prototype.add
      IDBObjectStore.prototype.add = function (value, ...rest) {
        if (value.id === 'b' && this.name === 'files' && !('room' in window))
          throw new DOMException('No room', 'QuotaExceededError')
        return add.call(this, value, ...rest)
      }
    })
    await openLibrary(p)
    await expect(p.getByRole('article')).toHaveCount(2)
    const content = await databaseContent(tool)
    expect(content.projects.map((r) => r.id)).toEqual(['b'])
    expect(content.entries.map((r) => r.id)).toEqual(['a'])
    await manage(p, 'Does not fit')
    const file = await downloadFrom(p, () => button(p, 'Export').click())
    expect([...(await bytesOf(file))]).toEqual(stuck.file)
    await p.keyboard.press('Escape')

    await p.evaluate(() => Object.assign(window, { room: true }))
    await card(p, 'Does not fit').getByRole('button').first().click()
    await isSaved(p)
    expect((await databaseContent(tool)).projects).toEqual([])
  })

  for (const action of ['Delete', 'Rename'])
    test(`${action} asks again about a project that another tab moved and changed`, async ({
      page: p,
      context,
    }) => {
      const tool = await outside(context)
      await createEarlierDatabase(tool, [earlier('a', 'Sketch')])
      await p.addInitScript(() => {
        const add = IDBObjectStore.prototype.add
        IDBObjectStore.prototype.add = function (value, ...rest) {
          if (this.name === 'files')
            throw new DOMException('No room', 'QuotaExceededError')
          return add.call(this, value, ...rest)
        }
      })
      await openLibrary(p)
      // Opened before the change, so the dialog still knows the earlier project.
      await manage(p, 'Sketch')
      const q = await context.newPage()
      await openProject(q, 'Sketch')
      await draw(q)
      await isSaved(q)
      const before = await storedProjects(tool)

      const file = await downloadFrom(p, () => button(p, 'Export').click())
      expect([...(await bytesOf(file))]).toEqual(before[0].file)
      await p.getByLabel('Project name').fill('Renamed')
      if (action === 'Delete') {
        await confirmDelete(p)
        await expect(dialog(p, 'Project information')).toContainText(
          '“Sketch” was changed in another tab',
        )
        await keepProject(p)
      } else {
        await button(p, action).click()
        await expect(p.getByText('It was not renamed')).toBeVisible()
      }
      expect(await storedProjects(tool)).toEqual(before)
    })

  test('a move that stops half way is not mistaken for a complete library', async ({
    page: p,
    context,
  }) => {
    const tool = await outside(context)
    await createEarlierDatabase(tool, [
      earlier('a', 'One'),
      earlier('b', 'Two'),
    ])
    // Holds the answer to one read inside the move of the second project.
    await p.addInitScript(() => {
      const get = IDBObjectStore.prototype.get
      IDBObjectStore.prototype.get = function (key) {
        const request = get.call(this, key)
        if (this.name !== 'projects' || key !== 'b') return request
        let answer: ((event: Event) => void) | null = null
        Object.defineProperty(request, 'onsuccess', {
          set: (listener) => (answer = listener),
        })
        request.addEventListener('success', (event) => {
          const wait = () => {
            if ('room' in window) answer?.call(request, event)
            else get.call(this, key).onsuccess = wait
          }
          wait()
        })
        return request
      }
    })
    await openLibrary(p)
    await expect(card(p, 'One')).toBeVisible()
    await expect(p.getByText('Still loading your projects')).toBeVisible()
    await expect(p.getByText('More projects appear')).toBeVisible({
      timeout: 8000,
    })
    await p.evaluate(() => Object.assign(window, { room: true }))
    await expect(card(p, 'Two')).toBeVisible()
    await expect(p.getByText('More projects appear')).toHaveCount(0)
  })

  test('two tabs moving at once move each project once', async ({
    page: p,
    context,
  }) => {
    const tool = await outside(context)
    const names = ['One', 'Two', 'Three', 'Four']
    await createEarlierDatabase(
      tool,
      names.map((name) => earlier(name, name)),
    )
    const q = await context.newPage()
    await Promise.all([openLibrary(p), openLibrary(q)])
    for (const page of [p, q])
      await expect(page.getByRole('article')).toHaveCount(4)
    const after = await databaseContent(tool)
    expect(after.entries).toHaveLength(4)
    expect(after.files).toHaveLength(4)
    expect(after.projects).toEqual([])
  })

  test('a late save of an earlier version is announced, never applied, and recovered once', async ({
    page: p,
    context,
  }) => {
    const tool = await outside(context)
    await createEarlierDatabase(tool, [
      earlier('a', 'Kept'),
      earlier('b', 'Deleted'),
    ])
    await openLibrary(p)
    await expect(p.getByRole('article')).toHaveCount(2)
    await manage(p, 'Deleted')
    await confirmDelete(p)
    await expect(p.getByRole('article')).toHaveCount(1)
    const before = await databaseContent(tool)

    await saveAsEarlierVersion(tool, earlier('a', 'Kept late'))
    // Unreadable bytes must survive the recovery as well.
    await saveAsEarlierVersion(tool, {
      ...earlier('b', 'Deleted late'),
      file: [9, 9],
    })
    await openLibrary(p)
    await expect(p.getByText('An older Inkspace tab saved')).toContainText(
      '2 projects',
    )
    await expect(p.getByRole('article')).toHaveCount(1)
    const announced = await databaseContent(tool)
    expect({ ...announced, projects: [] }).toEqual(before)

    const q = await context.newPage()
    await openLibrary(q)
    await expect(button(q, 'Recover as copies')).toBeVisible()
    await button(p, 'Recover as copies').click()
    await expect(card(p, 'Kept late (older tab)')).toBeVisible()
    await expect(card(p, 'Deleted late (older tab)')).toBeVisible()
    await button(q, 'Recover as copies').click()
    await expect(button(q, 'Recover as copies')).toHaveCount(0)
    const after = await databaseContent(tool)
    expect(after.entries).toHaveLength(3)
    expect(after.projects).toEqual([])
    expect(after.entries).toContainEqual(before.entries[0])
    expect(after.entries.some((entry) => entry.id === 'b')).toBe(false)
    expect(after.files.map((f) => f.file)).toContainEqual([9, 9])
  })

  test('a recovered copy lives under its own identity', async ({
    page: p,
    context,
  }) => {
    const tool = await outside(context)
    await createEarlierDatabase(tool, [earlier('a', 'Original')])
    await openLibrary(p)
    await expect(card(p, 'Original')).toBeVisible()
    await saveAsEarlierVersion(tool, earlier('a', 'Original'))
    const original = await row(tool, 'Original')
    await openLibrary(p)
    await button(p, 'Recover as copies').click()
    const COPY = 'Original (older tab)'
    await card(p, COPY).getByRole('button').first().click()
    await isSaved(p)
    await expect(button(p, COPY)).toBeVisible()
    await draw(p)
    await isSaved(p)
    const saved = (await row(tool, COPY))!
    expect(saved.id).not.toBe('a')
    expect(contentOf(saved.file)).toMatchObject({ id: saved.id, title: COPY })
    expect(contentOf(saved.file).cloudId).toBeUndefined()

    await openProject(p, COPY)
    await openLibrary(p)
    await manage(p, COPY)
    await p.getByLabel('Project name').fill('Recovered')
    await button(p, 'Rename').click()
    await expect(card(p, 'Recovered')).toBeVisible()
    expect((await row(tool, 'Recovered'))!.id).toBe(saved.id)
    await manage(p, 'Recovered')
    await button(p, 'Duplicate').click()
    await expect(card(p, 'Recovered copy')).toBeVisible()
    await manage(p, 'Recovered')
    await confirmDelete(p)
    await expect(card(p, 'Recovered')).toHaveCount(0)
    expect(await row(tool, 'Original')).toEqual(original)
    expect(await storedProjects(tool)).toHaveLength(2)
  })
})

test.describe('several tabs', () => {
  test('the second of two saves is refused, and its work is kept as a copy', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    const q = await secondTab(context)
    await draw(p)
    await isSaved(p)
    const other = (await storedProjects(p))[0]
    // A clock that goes back must not decide which one is newer.
    await q.evaluate(() => {
      const now = Date.now
      Date.now = () => now() - 365 * 86400_000
    })
    await draw(q, 0.7)
    await expect(status(q)).toHaveText(CONFLICT, { timeout: 10000 })
    await expect(q.getByText('was changed in another tab')).toBeVisible()
    expect(await storedProjects(p)).toEqual([other])

    // Drawing goes on without another attempt.
    await draw(q, 0.8)
    await button(status(q), CONFLICT).click()
    const box = dialog(q, CONFLICT)
    await expect(button(box, 'Save as a copy')).toBeFocused()
    await button(box, 'Save as a copy').click()
    await expect(q.getByRole('dialog')).toHaveCount(0)
    await isSaved(q)
    await expect(button(q, UNTITLED + ' copy')).toBeVisible()
    await expect(title(q, 'Undo')).toBeEnabled()
    const rows = await storedProjects(p)
    expect(rows).toHaveLength(2)
    expect(rows).toContainEqual(other)

    // The copy is a normal project from here on.
    await draw(q, 0.5)
    await isSaved(q)
    expect(await storedProjects(p)).toContainEqual(other)
    await draw(p, 0.6)
    await isSaved(p)
  })

  test('the newer version can be opened instead, after a question', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    const q = await secondTab(context)
    await draw(p)
    await isSaved(p)
    const other = (await storedProjects(p))[0]
    await draw(q, 0.7)
    await expect(status(q)).toHaveText(CONFLICT, { timeout: 10000 })
    // Saving by hand leads to the same decision.
    await menu(q, 'Save locally')
    const box = dialog(q, CONFLICT)
    q.once('dialog', (question) => question.dismiss())
    await button(box, 'Open the newer version').click()
    await expect(box).toBeVisible()
    q.once('dialog', (question) => question.accept())
    await button(box, 'Open the newer version').click()
    await expect(q.getByRole('dialog')).toHaveCount(0)
    await isSaved(q)
    expect(await storedProjects(p)).toEqual([other])
    await draw(q, 0.7)
    await isSaved(q)
  })

  test('a project deleted elsewhere stays deleted, and a failed copy changes nothing', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    const q = await secondTab(context)
    await openLibrary(p)
    await manage(p, UNTITLED)
    await confirmDelete(p)
    await expect.poll(async () => (await storedProjects(p)).length).toBe(0)
    await draw(q)
    await expect(status(q)).toHaveText(DELETED, { timeout: 10000 })
    expect(await storedProjects(p)).toEqual([])

    await button(status(q), DELETED).click()
    const box = dialog(q, DELETED)
    await expect(box).toContainText('was deleted from the library')
    await expect(box).toContainText('Your unsaved changes exist only here')
    await expect(button(box, 'Open the newer version')).toHaveCount(0)
    await q.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function () {
        IDBObjectStore.prototype.put = put
        throw new DOMException('Full', 'QuotaExceededError')
      }
    })
    await button(box, 'Save as a copy').click()
    await expect(box.getByRole('alert')).toContainText('storage full')
    await expect(status(q)).toHaveText(DELETED)
    await button(box, 'Save as a copy').click()
    await isSaved(q)
    expect((await storedProjects(p)).map((r) => r.title)).toEqual([
      UNTITLED + ' copy',
    ])
  })

  test('a copy that storage confirms late ends the question and stays the only one', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    const q = await secondTab(context)
    await draw(p)
    await isSaved(p)
    await draw(q, 0.7)
    await expect(status(q)).toHaveText(CONFLICT, { timeout: 10000 })
    await button(status(q), CONFLICT).click()
    const box = dialog(q, CONFLICT)
    const release = await holdProjectChanges(p, 'moved')
    await button(box, 'Save as a copy').click()
    await expect(box.getByRole('alert')).toContainText('does not know yet', {
      timeout: 15000,
    })
    await release()
    await expect(q.getByText('Saved as a copy.')).toBeVisible()
    await expect(box).toHaveCount(0)
    await isSaved(q)
    expect(await storedProjects(p)).toHaveLength(2)
  })

  test('closing a document by keeping a copy closes its tab', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    const q = await secondTab(context)
    await draw(p)
    await isSaved(p)
    await draw(q, 0.7)
    await expect(status(q)).toHaveText(CONFLICT, { timeout: 10000 })
    await title(q, 'Close ' + UNTITLED).click()
    await button(dialog(q, CONFLICT), 'Save as a copy').click()
    await expect(canvas(q)).toBeHidden()
    await expect.poll(async () => (await storedProjects(p)).length).toBe(2)
    await button(q, 'Home').click()
    await button(q, 'Start drawing').click()
    await isSaved(q)
    await expect(q.getByTitle(/^Close Untitled/)).toHaveCount(1)
  })

  test('different projects in two tabs are both stored', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    const q = await context.newPage()
    await startDrawing(q)
    await Promise.all([draw(p), draw(q)])
    await Promise.all([isSaved(p), isSaved(q)])
    expect(await storedProjects(p)).toHaveLength(2)
  })

  test('only closing a refused document asks first; every other way keeps it', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    const q = await secondTab(context)
    await draw(p)
    await isSaved(p)
    await draw(q, 0.7)
    await expect(status(q)).toHaveText(CONFLICT, { timeout: 10000 })
    const before = await storedProjects(p)
    const box = dialog(q, CONFLICT)
    const refused = q
      .getByRole('navigation', { name: 'Open documents' })
      .getByRole('button', { name: UNTITLED, exact: true })
    const ways: [string, () => Promise<unknown>][] = [
      [
        'library',
        async () => {
          await menu(q, 'Library')
          await expect(
            q.getByRole('heading', { name: 'Library' }),
          ).toBeVisible()
          await button(q, 'Studio').click()
        },
      ],
      [
        'new canvas',
        async () => {
          await menu(q, 'New canvas')
          await q.getByLabel('Project name').fill('Next')
          await q.getByLabel('Width', { exact: true }).fill('64')
          await button(q, 'Create canvas').click()
          await expect(canvas(q)).toHaveAttribute('width', '64')
        },
      ],
      [
        'import',
        async () => {
          await menu(q, 'Import project')
          await chooseFile(q, project('x', 'Imported'))
          await expect(canvas(q)).toHaveAttribute('width', '40')
        },
      ],
    ]
    for (const [name, leave] of ways)
      await test.step(name, async () => {
        await leave()
        await expect(q.getByRole('dialog')).toHaveCount(0)
        await refused.click()
        await expect(status(q)).toHaveText(CONFLICT)
        await expect(canvas(q)).toHaveAttribute('width', '1280')
        await expect(title(q, 'Undo')).toBeEnabled()
        await title(q, 'Close ' + UNTITLED).click()
        await button(box, 'Keep drawing').click()
        await expect(q.getByRole('dialog')).toHaveCount(0)
        await expect(status(q)).toHaveText(CONFLICT)
      })
    await title(q, 'Close ' + UNTITLED).click()
    await button(box, 'Discard changes').click()
    await expect(refused).toHaveCount(0)
    // Closing releases no save that was dropped.
    await menu(q, 'Library')
    await card(q, UNTITLED).getByRole('button').first().click()
    await isSaved(q)
    const after = await storedProjects(p)
    expect(after.filter((row) => row.id === before[0].id)).toEqual(before)
  })

  type Change = 'save' | 'rename' | 'delete'
  const changes: Record<
    Change,
    {
      prepare(p: Page): Promise<unknown>
      start(p: Page): Promise<unknown>
      refused(p: Page, deleted: boolean): Promise<unknown>
    }
  > = {
    save: {
      prepare: (p) => openProject(p, UNTITLED),
      start: async (p) => {
        await draw(p)
        await expect(status(p)).toHaveText('Saving…', { timeout: 5000 })
      },
      refused: (p, deleted) =>
        expect(status(p)).toHaveText(deleted ? DELETED : CONFLICT),
    },
    rename: {
      prepare: async (p) => {
        await openLibrary(p)
        await manage(p, UNTITLED)
        await p.getByLabel('Project name').fill('Renamed')
      },
      start: (p) => button(p, 'Rename').click(),
      refused: (p) => expect(p.getByText('It was not renamed')).toBeVisible(),
    },
    delete: {
      prepare: async (p) => {
        await openLibrary(p)
        await manage(p, UNTITLED)
      },
      start: confirmDelete,
      refused: async () => {},
    },
  }
  const kinds: Change[] = ['save', 'rename', 'delete']
  for (const first of kinds)
    for (const second of kinds)
      test(`of an overlapping ${first} and ${second}, only the first takes effect`, async ({
        page: p,
        context,
      }) => {
        await startDrawing(p)
        const [start] = await storedProjects(p)
        const q = await context.newPage()
        const tool = await outside(context)
        await changes[first].prepare(p)
        await changes[second].prepare(q)
        const release = await holdProjectChanges(tool, 'moved')
        const firstAsked = await watchProjectRequests(p)
        const secondAsked = await watchProjectRequests(q)
        await changes[first].start(p)
        await firstAsked.change()
        await changes[second].start(q)
        await secondAsked.readOrChange()
        await release()
        await changes[second].refused(q, first === 'delete')
        if (first === 'delete' && second === 'delete')
          await expect(
            q.getByText('There was nothing left to delete'),
          ).toBeVisible()
        await expect
          .poll(async () => (await storedProjects(tool))[0]?.revision)
          .not.toBe(start.revision)
        const rows = await storedProjects(tool)
        if (first === 'delete') expect(rows).toEqual([])
        else {
          expect(rows).toHaveLength(1)
          expect(rows[0].title).toBe(first === 'rename' ? 'Renamed' : UNTITLED)
          expect(contentOf(rows[0].file).title).toBe(rows[0].title)
          if (first === 'save')
            expect(contentOf(rows[0].file).layers).not.toEqual(
              contentOf(start.file).layers,
            )
        }
        if (first !== 'delete' && second === 'delete')
          await expect(dialog(q, 'Project information')).toContainText(
            `“${rows[0].title}” was changed`,
          )
      })
})

test.describe('storage problems', () => {
  test('a start reads no project file and writes nothing; opening reads one', async ({
    page: p,
    context,
  }) => {
    const tool = await outside(context)
    await createEarlierDatabase(
      tool,
      Array.from({ length: 20 }, (_, i) => earlier(`p${i}`, `Project ${i}`)),
    )
    await openLibrary(p)
    await expect(p.getByRole('article')).toHaveCount(20)
    await p.addInitScript(() => {
      const seen = { reads: 0, writes: 0 }
      Object.assign(window, { seen })
      const store = IDBObjectStore.prototype
      for (const name of ['get', 'getAll', 'openCursor'] as const) {
        const original = store[name] as (...args: unknown[]) => IDBRequest
        Object.assign(store, {
          [name](this: IDBObjectStore, ...args: unknown[]) {
            if (['files', 'projects'].includes(this.name)) seen.reads++
            return original.apply(this, args)
          },
        })
      }
      const transaction = IDBDatabase.prototype.transaction
      IDBDatabase.prototype.transaction = function (stores, mode, options) {
        if (mode === 'readwrite') seen.writes++
        return transaction.call(this, stores, mode, options)
      }
    })
    await openLibrary(p)
    await expect(p.getByRole('article')).toHaveCount(20)
    const seen = () =>
      p.evaluate(
        () =>
          (window as unknown as { seen: { reads: number; writes: number } })
            .seen,
      )
    expect(await seen()).toEqual({ reads: 0, writes: 0 })
    await card(p, 'Project 7').getByRole('button').first().click()
    await isSaved(p)
    expect(await seen()).toEqual({ reads: 1, writes: 0 })
    await menu(p, 'Library')
    await card(p, 'Project 8').getByRole('button').first().click()
    await expect(title(p, 'Close Project 8')).toBeVisible()
    expect(await seen()).toEqual({ reads: 2, writes: 0 })
    await button(p, 'Project 7').click()
    await expect(button(p, 'Project 7')).toHaveAttribute('aria-pressed', 'true')
    // The document is still open, so nothing is read.
    expect(await seen()).toEqual({ reads: 2, writes: 0 })
    await menu(p, 'Mock cloud')
    await button(p, 'Sign in to demo').click()
    await p.getByLabel('Email').fill('artist@example.com')
    await button(p, 'Sign in to demo').last().click()
    await expect(p.getByRole('dialog')).toContainText('Demo account')
    await p.keyboard.press('Escape')
    await menu(p, 'Mock cloud')
    await button(p, 'Simulate upload').click()
    await expect(p.getByRole('dialog')).toContainText('Mock · Simulated')
    expect(await seen()).toEqual({ reads: 3, writes: 0 })
  })

  test('a newer database is never changed', async ({ page: p, context }) => {
    await startDrawing(p)
    const tool = await outside(context)
    await saveAsEarlierVersion(tool, earlier('late', 'Late'))
    // The next version, without a store this one expects.
    await p.goto('/ink.svg')
    await tool.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.open('inkspace-local', 30)
          request.onupgradeneeded = () => {
            request.result.createObjectStore('later')
            request.result.deleteObjectStore('moved')
          }
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            request.result.close()
            resolve()
          }
        }),
    )
    const before = await databaseContent(tool)
    expect(before.version).toBe(30)
    await openLibrary(p)
    await expect(p.getByText('Inkspace was updated')).toBeVisible()
    await expect(button(p, 'Recover as copies')).toHaveCount(0)
    await manage(p, UNTITLED)
    await p.getByLabel('Project name').fill('Other')
    await button(p, 'Rename').click()
    const refusal = p.getByRole('alert')
    await expect(refusal).toContainText('updated in another tab')
    await confirmDelete(p)
    await expect(refusal).toContainText('updated in another tab')
    await p.keyboard.press('Escape')
    await card(p, UNTITLED).getByRole('button').first().click()
    await isSaved(p)
    await draw(p)
    await expect(status(p)).toHaveText('Save failed', { timeout: 10000 })
    const file = await downloadFrom(p, async () => {
      await title(p, 'Export artwork').click()
      await button(p, 'Download .inkproj').click()
    })
    expect(contentOf(await bytesOf(file)).title).toBe(UNTITLED)
    expect(await databaseContent(tool)).toEqual(before)
  })

  test('a blocked upgrade asks to close other tabs and then goes on', async ({
    page: p,
    context,
  }) => {
    const tool = await outside(context)
    await createEarlierDatabase(tool, [earlier('a', 'Waiting')])
    await tool.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const request = indexedDB.open('inkspace-local')
          request.onsuccess = () => {
            Object.assign(window, { db: request.result })
            resolve()
          }
        }),
    )
    await openLibrary(p)
    await expect(p.getByText('Close other Inkspace tabs')).toBeVisible()
    await expect(p.getByText('Your first canvas awaits')).toHaveCount(0)
    await tool.close()
    await expect(card(p, 'Waiting')).toBeVisible()
    await expect(p.getByText('Close other Inkspace tabs')).toHaveCount(0)
  })

  test('without storage the user can draw and export, and Retry works', async ({
    page: p,
  }) => {
    await p.addInitScript(() => {
      const open = IDBFactory.prototype.open
      IDBFactory.prototype.open = function (...args) {
        if (!('allowed' in window))
          throw new DOMException('Not here', 'SecurityError')
        return open.apply(this, args)
      }
    })
    await openLibrary(p)
    await expect(p.getByRole('alert')).toContainText('does not let Inkspace')
    await expect(p.getByText('Your first canvas awaits')).toHaveCount(0)
    await p.goto('/')
    await expect(p.getByRole('alert')).toBeVisible()
    expect(await startupMarks(p)).toEqual([
      'inkspace:library:app-start',
      'inkspace:library:db-requested',
      'inkspace:library:db-failed',
    ])
    await button(p, 'Start drawing').click()
    await draw(p)
    await expect(status(p)).toHaveText('Save failed', { timeout: 10000 })
    for (const kind of ['Download PNG', 'Download .inkproj'])
      await downloadFrom(p, async () => {
        await title(p, 'Export artwork').click()
        await button(p, kind).click()
      })
    await title(p, 'Close ' + UNTITLED).click()
    const box = notSavedQuestion(p, UNTITLED)
    await expect(button(box, 'Keep drawing')).toBeFocused()
    await button(box, 'Discard changes').click()
    await expect(p.getByRole('alert')).toContainText('does not let Inkspace')
    await p.evaluate(() => Object.assign(window, { allowed: true }))
    await button(p, 'Retry').click()
    await expect(p.getByText('Your first canvas awaits')).toBeVisible()
    await expect(p.getByRole('alert')).toHaveCount(0)
  })

  test('an aborted save keeps the last version and never reports success', async ({
    page: p,
  }) => {
    await startDrawing(p)
    const before = await storedProjects(p)
    await p.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args)
        // After the entry was written, before its file is.
        if (this.name === 'files' && !('repaired' in window))
          this.transaction.abort()
        return request
      }
    })
    await draw(p)
    await expect(status(p)).toHaveText('Save failed', { timeout: 10000 })
    expect(await storedProjects(p)).toEqual(before)
    await p.evaluate(() => Object.assign(window, { repaired: true }))
    await menu(p, 'Save locally')
    await isSaved(p)
    expect(await storedProjects(p)).not.toEqual(before)
  })

  test('slow storage is explained, drawing stays possible, and the list appears by itself', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    await p.goto('/ink.svg')
    const tool = await outside(context)
    const release = await holdProjectChanges(tool)
    await openLibrary(p)
    await expect(p.getByText('Opening library…')).toBeVisible()
    await expect(p.getByText('is slow to open its storage')).toBeVisible({
      timeout: 8000,
    })
    await expect(button(p, 'Reload')).toBeVisible()
    await expect(p.getByText('Your first canvas awaits')).toHaveCount(0)
    await button(p, 'New canvas').click()
    await expect(button(p, 'Create canvas')).toBeEnabled()
    await p.keyboard.press('Escape')
    await release()
    await expect(card(p, UNTITLED)).toBeVisible()
    await expect(p.getByText('is slow to open its storage')).toHaveCount(0)
    await expect
      .poll(() => startupMarks(p))
      .toEqual([
        'inkspace:library:app-start',
        'inkspace:library:db-requested',
        'inkspace:library:db-open',
        'inkspace:library:list-read',
        'inkspace:library:list-shown',
      ])
  })

  test('local projects that are still unknown are not called empty beside cloud projects', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    await p.goto('/ink.svg')
    const release = await holdProjectChanges(await outside(context))
    await openLibrary(p)
    // The login and its demo projects need no local storage.
    await expect(p.getByText('Opening library…')).toBeVisible()
    await button(p, 'Sign in').click()
    await p.getByLabel('Email').fill('artist@example.com')
    await button(p, 'Sign in to demo').click()
    await expect(p.getByRole('dialog')).toContainText('Demo account')
    await p.keyboard.press('Escape')
    await expect(p.getByRole('article').first()).toBeVisible()
    await button(p, 'Local').click()
    await expect(p.getByText('Your first canvas awaits')).toHaveCount(0)
    await expect(p.locator('.wait')).toBeVisible()
    await release()
    await expect(card(p, UNTITLED)).toBeVisible()
  })

  test('a save without an answer holds nothing up, and its late result changes only storage', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    await startDrawing(p)
    const [before] = await storedProjects(p)
    const tool = await outside(context)
    const release = await holdProjectChanges(tool)
    await draw(p)
    await p.clock.runFor(1500)
    await expect(status(p)).toHaveText('Saving…')
    await p.clock.runFor(10500)
    await expect(status(p)).toHaveText('Storage is not responding')
    await draw(p, 0.7)
    await p.clock.runFor(1500)
    await downloadFrom(p, async () => {
      await title(p, 'Export artwork').click()
      await button(p, 'Download .inkproj').click()
    })

    await menu(p, 'New canvas')
    await p.getByLabel('Project name').fill('Next')
    await button(p, 'Create canvas').click()
    // Another document needs no answer. Closing the one that waits asks.
    await expect(button(p, 'Next')).toBeVisible()
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await title(p, 'Close ' + UNTITLED).click()
    const box = notSavedQuestion(p, UNTITLED)
    await expect(box.getByRole('alert')).toContainText('has not answered')
    await button(box, 'Close without waiting').click()
    await expect(title(p, 'Close ' + UNTITLED)).toHaveCount(0)
    await draw(p)
    await expect(title(p, 'Undo')).toBeEnabled()
    await release()
    await p.clock.runFor(3000)
    await isSaved(p)
    const rows = await storedProjects(p)
    expect(rows.map((r) => r.title).sort()).toEqual(['Next', UNTITLED])
    // The write that had no answer landed once, for its own project.
    const late = rows.find((r) => r.id === before.id)!
    expect(late.revision).not.toBe(before.revision)
  })

  test('reloading asks first while a write has no answer', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    await p.goto('/ink.svg')
    const tool = await outside(context)
    const release = await holdProjectChanges(tool)
    await p.clock.install()
    await p.goto('/')
    await button(p, 'Start drawing').click()
    await draw(p)
    await p.clock.runFor(12000)
    await expect(status(p)).toHaveText('Storage is not responding')
    await menu(p, 'Library')
    const box = notSavedQuestion(p, UNTITLED)
    await p.evaluate(() => Object.assign(window, { sameVisit: true }))
    await button(p, 'Reload').click()
    await p.clock.runFor(11000)
    await expect(box.getByRole('alert')).toContainText('has not answered')
    await button(box, 'Keep drawing').click()
    await expect(box).toHaveCount(0)
    expect(await p.evaluate(() => 'sameVisit' in window)).toBe(true)

    await button(p, 'Reload').click()
    // Once the write has ended, nothing would be lost any more.
    const reloaded = p.waitForEvent('load')
    await release()
    await reloaded
    expect(await storedProjects(tool)).toHaveLength(2)
  })

  test('a project stored while the list was read is not forgotten', async ({
    page: p,
    context,
  }) => {
    await openLibrary(p)
    await expect(p.getByText('Your first canvas awaits')).toBeVisible()
    const tool = await outside(context)
    const list = await holdNextRead(p, 'entries', 'getAll')
    await button(p, 'Home').click()
    await list.asked()
    // The first save is requested before the list arrives, and confirmed after it.
    const write = await holdProjectChanges(tool, 'moved')
    await p.evaluate(() => {
      const { get } = IDBObjectStore.prototype
      IDBObjectStore.prototype.get = function (key) {
        if (this.transaction.mode === 'readwrite')
          Object.assign(window, { writing: true })
        return get.call(this, key)
      }
    })
    await button(p, 'Start drawing').click()
    await p.waitForFunction(() => 'writing' in window)
    await list.release()
    await write()
    await isSaved(p)

    const release = await holdProjectChanges(tool)
    await menu(p, 'Library')
    await expect(p.getByText('Opening library…')).toBeVisible()
    await expect(p.getByText('Your first canvas awaits')).toHaveCount(0)
    await release()
    await expect(card(p, UNTITLED)).toBeVisible()
  })

  test('a drawing without a confirmed save is not called an empty library', async ({
    page: p,
    context,
  }) => {
    await openLibrary(p)
    await expect(p.getByText('Your first canvas awaits')).toBeVisible()
    const tool = await outside(context)
    const release = await holdProjectChanges(tool, 'moved')
    await button(p, 'Home').click()
    await button(p, 'Start drawing').click()
    await draw(p)
    await menu(p, 'Library')
    await expect(p.getByText('Your drawing is not saved')).toBeVisible()
    await expect(p.getByText('Your first canvas awaits')).toHaveCount(0)
    await release()
    await expect(card(p, UNTITLED)).toBeVisible()
    await expect(p.getByText('Your drawing is not saved')).toHaveCount(0)

    // Once it is deleted, the library is known to be empty.
    await manage(p, UNTITLED)
    await confirmDelete(p)
    await expect(p.getByText('Your first canvas awaits')).toBeVisible()
  })

  test('a drawing that is not saved by itself is not forgotten in an empty library', async ({
    page: p,
  }) => {
    await p.addInitScript(() => localStorage.setItem('autosave', 'false'))
    await p.goto('/')
    await button(p, 'Start drawing').click()
    await draw(p)
    await menu(p, 'Library')
    await expect(p.getByText('Your drawing is not saved')).toBeVisible()
    await button(p, 'Studio').click()
    await title(p, 'Close ' + UNTITLED).click()
    await button(p, 'Discard changes').click()
    await expect(p.getByText('Your first canvas awaits')).toBeVisible()
  })

  test('a drawing whose only project was deleted elsewhere is not forgotten', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    const tool = await outside(context)
    await openLibrary(tool)
    await manage(tool, UNTITLED)
    await confirmDelete(tool)
    await expect(status(p)).toHaveText(DELETED)
    await menu(p, 'Library')
    await expect(p.getByText('Your drawing is not saved')).toBeVisible()
    await expect(p.getByText('Your first canvas awaits')).toHaveCount(0)
  })

  test('newer changes are saved once when the answer arrives', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    await startDrawing(p)
    // The library knows the project before storage becomes silent.
    await menu(p, 'Library')
    await expect(card(p, UNTITLED)).toBeVisible()
    await button(p, 'Studio').click()
    const tool = await outside(context)
    const release = await holdProjectChanges(tool)
    await draw(p)
    await p.clock.runFor(1500)
    await expect(status(p)).toHaveText('Saving…')
    await p.clock.runFor(10500)
    await expect(status(p)).toHaveText('Storage is not responding')
    await p.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      const writes: string[] = []
      Object.assign(window, { writes })
      IDBObjectStore.prototype.put = function (...args) {
        writes.push(this.name)
        return put.apply(this, args)
      }
    })
    for (const y of [0.5, 0.6, 0.7]) {
      await draw(p, y)
      await p.clock.runFor(1500)
    }
    await menu(p, 'Library')
    // The library waits for nothing.
    await expect(card(p, UNTITLED)).toBeVisible()
    await release()
    await button(p, 'Studio').click()
    await isSaved(p)
    const writes = await p.evaluate(
      () => (window as unknown as { writes: string[] }).writes,
    )
    // The write that was waiting, and one with everything drawn since.
    expect(writes).toEqual(['entries', 'files', 'entries', 'files'])
    await openProject(p, UNTITLED)
    expect(await strokes(p)).toBe(4)
  })

  test('opening, renaming and deleting without an answer free the interface', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    await startDrawing(p)
    await openLibrary(p)
    await expect(card(p, UNTITLED)).toBeVisible()
    const tool = await outside(context)
    let release = await holdProjectChanges(tool)
    await card(p, UNTITLED).getByRole('button').first().click()
    await p.clock.runFor(4100)
    await expect(p.getByText('Storage is slow…')).toBeVisible()
    await button(p, 'Cancel').click()
    await expect(p.getByText('Storage is slow…')).toHaveCount(0)
    await release()
    // Reading goes on, and only the write gets no answer.
    release = await holdProjectChanges(tool, 'moved')
    await manage(p, UNTITLED)
    await p.getByLabel('Project name').fill('Late name')
    await button(p, 'Rename').click()
    await expect(p.getByText('Saving…')).toBeVisible()
    await p.clock.runFor(10100)
    await expect(p.getByRole('alert')).toContainText('does not know yet')
    await release()
    await p.keyboard.press('Escape')
    // The result shows by itself, and the cancelled project does not open.
    await expect(card(p, 'Late name')).toBeVisible()
    await expect(canvas(p)).toBeHidden()

    release = await holdProjectChanges(tool)
    await manage(p, 'Late name')
    await confirmDelete(p)
    await p.clock.runFor(10100)
    await expect(p.getByRole('alert')).toContainText('does not know yet')
    await p.keyboard.press('Escape')
    await release()
    await expect(card(p, 'Late name')).toHaveCount(0)
    expect(await storedProjects(tool)).toEqual([])
  })

  test('reading without an answer says that nothing was done', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    await startDrawing(p)
    await openLibrary(p)
    await expect(card(p, UNTITLED)).toBeVisible()
    const release = await holdProjectChanges(await outside(context))
    let downloads = 0
    p.on('download', () => downloads++)
    await manage(p, UNTITLED)
    for (const action of ['Export', 'Duplicate']) {
      await button(p, action).click()
      await p.clock.runFor(10100)
      await expect(p.getByRole('alert')).toContainText('nothing was done')
      await p.clock.runFor(5000)
      await expect(p.getByRole('alert')).toHaveCount(0)
    }
    await release()
    await button(p, 'Duplicate').click()
    await expect(card(p, UNTITLED + ' copy')).toHaveCount(1)
    expect(downloads).toBe(0)
  })

  test('a large project may take long to check and is still renamed', async ({
    page: p,
  }) => {
    await p.clock.install()
    await startDrawing(p)
    await openLibrary(p)
    await manage(p, UNTITLED)
    // Stands for slow unpacking: storage has answered, but the file is not checked yet.
    await p.evaluate(() => {
      const read = Blob.prototype.arrayBuffer
      const slow = new Promise<void>((resolve) =>
        Object.assign(window, { goOn: resolve }),
      )
      Blob.prototype.arrayBuffer = async function () {
        Object.assign(window, { checking: true })
        await slow
        return read.call(this)
      }
    })
    await p.getByLabel('Project name').fill('Renamed')
    await button(p, 'Rename').click()
    await p.waitForFunction(() => 'checking' in window)
    await p.clock.runFor(11000)
    await expect(p.getByRole('alert')).toHaveCount(0)
    await p.evaluate(() => (window as unknown as { goOn(): void }).goOn())
    await expect(card(p, 'Renamed')).toBeVisible()
  })

  test('a sample may take long to prepare and is still duplicated', async ({
    page: p,
  }) => {
    await p.clock.install()
    await openLibrary(p)
    await button(p, 'Samples').click()
    const image = await holdImage(p, '/1.jpg')
    await manage(p, 'Red Fuji')
    await button(p, 'Duplicate').click()
    await image.asked()
    await p.clock.runFor(11000)
    await expect(p.getByRole('alert')).toHaveCount(0)
    await image.release()
    await expect(p.getByRole('dialog')).toHaveCount(0, { timeout: 15000 })
    await button(p, 'Local').click()
    await expect(card(p, 'Red Fuji copy')).toBeVisible()
  })

  test('switching asks nothing when the save of the document left fails later', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await menu(p, 'New canvas')
    await p.getByLabel('Project name').fill('Second')
    await button(p, 'Create canvas').click()
    await expect(button(p, 'Second')).toHaveAttribute('aria-pressed', 'true')
    await isSaved(p)
    // The next save fails, but only when the test says so.
    await p.evaluate(() => {
      const read = Blob.prototype.arrayBuffer
      const held = new Promise<void>((resolve) =>
        Object.assign(window, { goOn: resolve }),
      )
      Blob.prototype.arrayBuffer = async function () {
        // Only whole project files; reading a project works on slices.
        if (this.type === 'application/zip') {
          Object.assign(window, { saving: true })
          await held
        }
        return read.call(this)
      }
      IDBObjectStore.prototype.put = () => {
        throw new DOMException('Full', 'QuotaExceededError')
      }
    })
    await draw(p)
    await button(p, UNTITLED).click()
    await p.waitForFunction(() => 'saving' in window)
    await button(p, 'Second').click()
    await p.evaluate(() => (window as unknown as { goOn(): void }).goOn())
    await expect(status(p)).toHaveText('Save failed')
    // Long enough for a question that should not come.
    await p.waitForTimeout(500)
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await expect(button(p, 'Second')).toHaveAttribute('aria-pressed', 'true')
    await button(p, UNTITLED).click()
    await expect(button(p, UNTITLED)).toHaveAttribute('aria-pressed', 'true')
    await expect(p.getByRole('dialog')).toHaveCount(0)
    // Closing asks, also about a document that is not shown.
    await title(p, 'Close Second').click()
    await expect(notSavedQuestion(p, 'Second')).toBeVisible()
  })

  test('everything local works offline once the app is loaded', async ({
    page: p,
    context,
  }) => {
    await startDrawing(p)
    await context.setOffline(true)
    await draw(p)
    await isSaved(p)
    const file = await downloadFrom(p, async () => {
      await title(p, 'Export artwork').click()
      await button(p, 'Download .inkproj').click()
    })
    await menu(p, 'Import project')
    await chooseFile(p, await bytesOf(file))
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await isSaved(p)
    // Another tab changes the project meanwhile.
    const id = (await storedProjects(p)).map((r) => r.id)
    for (const own of id)
      await storeProject(
        p,
        { id: own, title: UNTITLED },
        project(own, UNTITLED),
      )
    await draw(p)
    await expect(status(p)).toHaveText(CONFLICT, { timeout: 10000 })
    await button(status(p), CONFLICT).click()
    await button(p, 'Save as a copy').click()
    await isSaved(p)
    await menu(p, 'Library')
    await card(p, UNTITLED + ' copy')
      .getByRole('button')
      .first()
      .click()
    await isSaved(p)
    await context.setOffline(false)
  })
})
