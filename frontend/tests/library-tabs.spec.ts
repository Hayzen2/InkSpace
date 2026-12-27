// The library while projects change: in other tabs, and while it is still reading.
import { expect, test, type Page } from '@playwright/test'
import {
  countWork,
  holdFileWork,
  holdNextRead,
  recordCards,
  setHidden,
  work,
  workOf,
} from './test-support/library-probes'
import {
  fullRow,
  projectFile,
  row,
  seed,
} from './test-support/library-projects'
import {
  createEarlierDatabase,
  databaseContent,
  holdProjectChanges,
  type EarlierRow,
} from './test-support/project-database'
import { outside } from './test-support/library-projects'
import {
  button,
  canvas,
  card,
  confirmDelete,
  draw,
  isSaved,
  manage,
  menu,
  openLibrary,
  openProject,
  status,
  title,
} from './test-support/studio-actions'

const errors: string[] = []
test.beforeEach(({ context }) => {
  errors.length = 0
  context.on('weberror', (e) => errors.push(e.error().message))
})
test.afterEach(() => expect(errors).toEqual([]))

const names = (p: Page) => p.getByRole('article').locator('strong')
async function rename(p: Page, from: string, to: string) {
  await manage(p, from)
  await p.getByLabel('Project name').fill(to)
  await p.keyboard.press('Enter')
  await expect(card(p, to)).toBeVisible()
}
const pictureOf = (p: Page, name: string) =>
  card(p, name).locator('.thumbnail img').getAttribute('src')

test('a change in another tab appears after reading just that project', async ({
  page: p,
  context,
}) => {
  await seed(context, [fullRow('a', { title: 'Study' }), row('b')])
  await countWork(p)
  await openLibrary(p)
  await expect(names(p)).toHaveCount(2)
  const q = await context.newPage()
  await openLibrary(q)
  // One read of one project for each step, and nothing else.
  const step = async (
    act: () => Promise<unknown>,
    seen: () => Promise<unknown>,
  ) =>
    expect(
      await workOf(p, async () => {
        await act()
        await seen()
      }),
    ).toEqual({ entries: 1 })

  await step(
    async () => {
      await button(q, 'New canvas').click()
      await q.getByLabel('Project name').fill('Fresh')
      await button(q, 'Create canvas').click()
      await isSaved(q)
    },
    () => expect(card(p, 'Fresh')).toBeVisible(),
  )
  const before = await pictureOf(p, 'Fresh')
  await step(
    async () => {
      await draw(q)
      await isSaved(q)
    },
    () => expect.poll(() => pictureOf(p, 'Fresh')).not.toBe(before),
  )
  await menu(q, 'Library')
  await step(
    () => rename(q, 'Study', 'Sketch'),
    () => expect(card(p, 'Sketch')).toBeVisible(),
  )
  await step(
    async () => {
      await manage(q, 'Sketch')
      await button(q, 'Duplicate').click()
    },
    () => expect(card(p, 'Sketch copy')).toBeVisible(),
  )
  await step(
    async () => {
      await manage(q, 'Sketch')
      await confirmDelete(q)
    },
    () => expect(card(p, 'Sketch')).toHaveCount(0),
  )
})

test('a refused change is not announced', async ({ page: p, context }) => {
  const tool = await seed(context, [fullRow('a', { title: 'Study' })])
  await tool.evaluate(() => {
    const heard: string[] = []
    Object.assign(window, { heard })
    new BroadcastChannel('inkspace-projects').onmessage = (event) =>
      heard.push(event.data)
  })
  await openLibrary(p)
  await manage(p, 'Study')
  const drawing = await context.newPage()
  await openProject(drawing, 'Study')
  const deleting = await context.newPage()
  await openLibrary(deleting)
  await manage(deleting, 'Study')
  const q = await context.newPage()
  await openLibrary(q)
  await rename(q, 'Study', 'Sketch')
  // The first two are refused by the change itself, the last one before it.
  await draw(drawing)
  await expect(status(drawing)).toHaveText('Changed in another tab', {
    timeout: 10000,
  })
  await confirmDelete(deleting)
  await expect(deleting.getByText('Delete this newer version?')).toBeVisible()
  await p.getByLabel('Project name').fill('Other')
  await p.keyboard.press('Enter')
  await expect(p.getByText('It was not renamed')).toBeVisible()
  await p.keyboard.press('Escape')
  await manage(q, 'Sketch')
  await confirmDelete(q)
  await expect(card(p, 'Sketch')).toHaveCount(0)
  expect(
    await tool.evaluate(() => (window as unknown as { heard: string[] }).heard),
  ).toEqual(['a', 'a'])
})

test('a hidden page and the studio read nothing until the library is seen again', async ({
  page: p,
  context,
}) => {
  await seed(context, [
    fullRow('a', { title: 'Study' }),
    fullRow('b', { title: 'Other' }),
  ])
  await countWork(p)
  await openLibrary(p)
  await expect(names(p)).toHaveCount(2)
  const q = await context.newPage()
  await openLibrary(q)
  await setHidden(p, true)
  expect(await workOf(p, () => rename(q, 'Study', 'Sketch'))).toEqual({})
  expect(
    await workOf(p, async () => {
      await setHidden(p, false)
      await expect(card(p, 'Sketch')).toBeVisible()
    }),
  ).toEqual({ lists: 1 })

  await card(p, 'Other').getByRole('button').first().click()
  await isSaved(p)
  await expect(title(p, 'Close Other')).toBeVisible()
  expect(await workOf(p, () => rename(q, 'Sketch', 'Again'))).toEqual({})
  expect(
    await workOf(p, async () => {
      await menu(p, 'Library')
      await expect(card(p, 'Again')).toBeVisible()
    }),
  ).toEqual({ lists: 1 })
})

test('without messages between tabs, a visit shows the current state', async ({
  page: p,
  context,
}) => {
  await context.addInitScript(() =>
    Reflect.deleteProperty(window, 'BroadcastChannel'),
  )
  await seed(context, [fullRow('a', { title: 'Study' })])
  await openLibrary(p)
  await expect(card(p, 'Study')).toBeVisible()
  const q = await context.newPage()
  await openLibrary(q)
  await rename(q, 'Study', 'Sketch')
  await setHidden(p, true)
  await setHidden(p, false)
  await expect(card(p, 'Sketch')).toBeVisible()
})

test('a search also applies to what other tabs change', async ({
  page: p,
  context,
}) => {
  await seed(context, [
    fullRow('a', { title: 'Study' }),
    fullRow('b', { title: 'Boat' }),
  ])
  await openLibrary(p)
  await p.getByLabel('Search projects').fill('stud')
  await expect(names(p)).toHaveText(['Study'])
  const q = await context.newPage()
  await openLibrary(q)
  await rename(q, 'Boat', 'Studio')
  await expect(names(p)).toHaveText(['Studio', 'Study'])
  await rename(q, 'Study', 'Sketch')
  await expect(names(p)).toHaveText(['Studio'])
})

test.describe('an answer that was overtaken', () => {
  // Another tab reports a project, which makes this one read it.
  const announce = (q: Page, id: string) =>
    q.evaluate((id) => {
      const channel = new BroadcastChannel('inkspace-projects')
      channel.postMessage(id)
      setTimeout(() => channel.close(), 100)
    }, id)

  const reads = {
    'a single read': async (p: Page, tool: Page) => {
      const read = await holdNextRead(p, 'entries')
      await announce(tool, 'a')
      await read.asked()
      return read
    },
    'a read of the list': async (p: Page) => {
      const read = await holdNextRead(p, 'entries', 'getAll')
      await setHidden(p, false)
      await read.asked()
      return read
    },
  }
  for (const [name, start] of Object.entries(reads)) {
    test(`never brings back a deleted project: ${name}`, async ({
      page: p,
      context,
    }) => {
      const tool = await seed(context, [
        fullRow('a', { title: 'Study' }),
        row('b', { title: 'Other' }),
      ])
      await openLibrary(p)
      await expect(names(p)).toHaveCount(2)
      const read = await start(p, tool)
      await manage(p, 'Study')
      await confirmDelete(p)
      await expect(card(p, 'Study')).toHaveCount(0)
      const appeared = await recordCards(p)
      await read.release()
      // A later change shows that the held answer was handled.
      const q = await context.newPage()
      await openLibrary(q)
      await manage(q, 'Other')
      await button(q, 'Duplicate').click()
      await expect(card(p, 'Other copy')).toBeVisible()
      expect(await appeared()).not.toContain('Study')
      expect(
        (await databaseContent(tool)).entries.map((r) => r.id),
      ).not.toContain('a')
    })

    test(`shows the newer state of a renamed project: ${name}`, async ({
      page: p,
      context,
    }) => {
      const tool = await seed(context, [
        fullRow('a', { title: 'Study' }),
        row('b', { title: 'Other' }),
      ])
      await openLibrary(p)
      await expect(names(p)).toHaveCount(2)
      const read = await start(p, tool)
      await rename(p, 'Study', 'Sketch')
      const appeared = await recordCards(p)
      await read.release()
      const q = await context.newPage()
      await openLibrary(q)
      await manage(q, 'Other')
      await button(q, 'Duplicate').click()
      await expect(card(p, 'Other copy')).toBeVisible()
      await expect(card(p, 'Sketch')).toBeVisible()
      expect(await appeared()).not.toContain('Study')
    })

    test(`loses no message that arrives meanwhile: ${name}`, async ({
      page: p,
      context,
    }) => {
      const tool = await seed(context, [
        fullRow('a', { title: 'Study' }),
        row('b', { title: 'Other' }),
      ])
      await countWork(p)
      await openLibrary(p)
      await expect(names(p)).toHaveCount(2)
      const read = await start(p, tool)
      const q = await context.newPage()
      await openLibrary(q)
      await rename(q, 'Study', 'Second')
      await rename(q, 'Second', 'Third')
      await rename(q, 'Third', 'Fourth')
      expect(
        await workOf(p, async () => {
          await read.release()
          await expect(card(p, 'Fourth')).toBeVisible()
        }),
        // Three messages, one read.
      ).toEqual({ entries: 1 })
      await expect(names(p)).toHaveCount(2)
    })
  }

  test('a message during a running action is not lost', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [
      fullRow('a', { title: 'Study' }),
      fullRow('b', { title: 'Other' }),
    ])
    await openLibrary(p)
    await expect(names(p)).toHaveCount(2)
    const q = await context.newPage()
    await openLibrary(q)
    const release = await holdProjectChanges(tool, 'moved')
    await manage(p, 'Study')
    await button(p, 'Duplicate').click()
    await expect(p.getByText('Saving…')).toBeVisible()
    await manage(q, 'Other')
    await q.getByLabel('Project name').fill('Changed')
    await q.keyboard.press('Enter')
    await expect(
      q.getByText('Waiting for your browser’s storage…'),
    ).toBeVisible()
    await release()
    await expect(card(p, 'Study copy')).toBeVisible()
    await expect(card(p, 'Changed')).toBeVisible()
    await expect(names(p)).toHaveCount(3)
  })

  test('a message while an action prepares its file is not lost', async ({
    page: p,
    context,
  }) => {
    await seed(context, [
      fullRow('a', { title: 'Study' }),
      fullRow('b', { title: 'Other' }),
    ])
    await openLibrary(p)
    await manage(p, 'Study')
    const work = await holdFileWork(p)
    await p.getByLabel('Project name').fill('Renamed')
    await p.keyboard.press('Enter')
    await work.started()
    const q = await context.newPage()
    await openLibrary(q)
    await rename(q, 'Other', 'Changed')
    await expect(card(p, 'Changed')).toBeVisible()
    await expect(p.getByText('Preparing…')).toBeVisible()
    await work.release()
    await expect(names(p)).toHaveText(['Renamed', 'Changed'])
  })
})

test('a list that could not be read does not stop the library from following', async ({
  page: p,
  context,
}) => {
  const tool = await outside(context)
  const earlier = (id: string): EarlierRow => ({
    id,
    title: id,
    updatedAt: 1,
    file: [...projectFile(id, id)],
  })
  await createEarlierDatabase(tool, [earlier('a'), earlier('b')])
  // This tab cannot move the first project. While it looks at it again, another tab
  // moves both.
  await p.addInitScript(() => {
    IDBObjectStore.prototype.add = () => {
      throw new DOMException('No room', 'QuotaExceededError')
    }
  })
  await p.goto('/')
  await expect(names(p)).toHaveCount(2)
  const read = await holdNextRead(p, 'projects')
  await setHidden(p, false)
  await read.asked()
  const q = await context.newPage()
  await openLibrary(q)
  await expect
    .poll(async () => (await databaseContent(tool)).moved)
    .toEqual(['a', 'b'])
  await p.evaluate(() => {
    const { getAll } = IDBObjectStore.prototype
    IDBObjectStore.prototype.getAll = () => {
      IDBObjectStore.prototype.getAll = getAll
      throw new DOMException('Broken', 'UnknownError')
    }
  })
  await setHidden(p, false)
  await expect(p.getByRole('alert')).toBeVisible()
  await read.release()
  await rename(q, 'b', 'Followed')
  await expect(card(p, 'Followed')).toBeVisible()
})

test('document tabs follow a project that another tab renamed or deleted', async ({
  page: p,
  context,
}) => {
  await seed(context, [
    fullRow('a', { title: 'Study' }),
    fullRow('b', { title: 'Other' }),
  ])
  await openProject(p, 'Study')
  await draw(p)
  await isSaved(p)
  await menu(p, 'Library')
  const q = await context.newPage()
  await openLibrary(q)
  await rename(q, 'Study', 'Sketch')
  await card(p, 'Sketch').getByRole('button').first().click()
  // The document keeps its title and its undo steps, and says what happened.
  await expect(title(p, 'Close Study')).toBeVisible()
  await expect(title(p, 'Close Sketch')).toHaveCount(0)
  await expect(status(p)).toHaveText('Changed in another tab')
  await expect(title(p, 'Undo')).toBeEnabled()
  await menu(p, 'Library')
  await card(p, 'Other').getByRole('button').first().click()
  await expect(title(p, 'Close Other')).toBeVisible()
  await manage(q, 'Sketch')
  await confirmDelete(q)
  await expect(card(q, 'Sketch')).toHaveCount(0)
  await button(p, 'Study').click()
  await expect(status(p)).toHaveText('Project deleted')
  await expect(title(p, 'Undo')).toBeEnabled()
  await expect(title(p, 'Close Study')).toBeVisible()
  await expect(title(p, 'Close Other')).toBeVisible()
})

test('projects of an earlier version are shown first and then moved one by one, once', async ({
  page: p,
  context,
}) => {
  const tool = await outside(context)
  const rows: EarlierRow[] = ['One', 'Two', 'Three'].map((name, i) => ({
    id: name,
    title: name,
    updatedAt: 1000 + i,
    file: [...projectFile(name, name)],
  }))
  await createEarlierDatabase(tool, rows)
  await countWork(p)
  await openLibrary(p)
  await expect(names(p)).toHaveText(['Three', 'Two', 'One'])
  expect(await work(p)).toMatchObject({ writes: 3, unpacked: 0, packed: 0 })
  const after = await databaseContent(tool)
  expect(after.projects).toEqual([])
  for (const { id, updatedAt, file } of rows) {
    expect(after.entries.find((r) => r.id === id)!.updatedAt).toBe(updatedAt)
    expect(after.files.find((r) => r.id === id)!.file).toEqual(file)
  }
  await openLibrary(p)
  await expect(names(p)).toHaveCount(3)
  expect(await work(p)).toMatchObject({ writes: 0, files: 0, unpacked: 0 })
  expect(await databaseContent(tool)).toEqual(after)
})

test('a new, a saved and an imported project need no new list', async ({
  page: p,
  context,
}) => {
  await seed(context, [row('b', { title: 'Other' })])
  await countWork(p)
  await openLibrary(p)
  await expect(names(p)).toHaveCount(1)
  // The studio stores it while the library is not shown; a visit reads the list once.
  await button(p, 'New canvas').click()
  await p.getByLabel('Project name').fill('Fresh')
  await button(p, 'Create canvas').click()
  await expect(canvas(p)).toBeVisible()
  await isSaved(p)
  expect(
    await workOf(p, async () => {
      await draw(p)
      await isSaved(p)
      await menu(p, 'Import project')
      await p.locator('input[type=file]').setInputFiles({
        name: 'a.inkproj',
        mimeType: 'application/zip',
        buffer: Buffer.from(projectFile('x', 'Imported')),
      })
      await expect(p.getByRole('dialog')).toHaveCount(0)
      await expect(title(p, 'Close Imported')).toBeVisible()
      await isSaved(p)
    }),
  ).not.toHaveProperty('lists')
  expect(
    await workOf(p, async () => {
      await menu(p, 'Library')
      await expect(card(p, 'Imported')).toBeVisible()
    }),
  ).toEqual({ lists: 1 })
  expect(
    await workOf(p, async () => {
      await rename(p, 'Imported', 'Sketch')
      await manage(p, 'Sketch')
      await button(p, 'Duplicate').click()
      await expect(card(p, 'Sketch copy')).toBeVisible()
      await manage(p, 'Sketch')
      await confirmDelete(p)
      await expect(card(p, 'Sketch')).toHaveCount(0)
    }),
    // One file read for the rename, one single entry for the copy.
  ).toEqual({ entries: 2, files: 1, unpacked: 1, writes: 3 })
  await openProject(p, 'Sketch copy')
})
