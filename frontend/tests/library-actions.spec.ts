// Renaming, duplicating and deleting stored projects: slow and silent storage, other
// tabs, and what is stored in the end.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  countWork,
  holdFileWork,
  holdImage,
  holdNextRead,
  recordCards,
  workOf,
} from './test-support/library-probes'
import {
  fullRow,
  outside,
  projectFile,
  row,
  seed,
} from './test-support/library-projects'
import {
  createEarlierDatabase,
  databaseContent,
  holdProjectChanges,
  saveAsEarlierVersion,
  storedProjects,
  watchProjectRequests,
} from './test-support/project-database'
import {
  button,
  bytesOf,
  canvas,
  card,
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
const box = (p: Page) => dialog(p, 'Project information')
const field = (p: Page) => p.getByLabel('Project name')
const alert = (p: Page) => p.getByRole('alert')
const LOCKED = 'still waiting for the result of your last change'
const damagedPicture = 'data:image/jpeg;base64,AAAA'

type Action = 'rename' | 'duplicate' | 'delete'
const ACTIONS: Action[] = ['rename', 'duplicate', 'delete']
const DONE = {
  rename: 'renamed',
  duplicate: 'duplicated',
  delete: 'deleted',
}
// From the open project dialog.
const start: Record<Action, (p: Page) => Promise<unknown>> = {
  async rename(p) {
    await field(p).fill('Renamed')
    await button(p, 'Rename').click()
  },
  duplicate: (p) => button(p, 'Duplicate').click(),
  delete: confirmDelete,
}
// The titles that are stored after the action on "Study".
const RESULT: Record<Action, string[]> = {
  rename: ['Renamed'],
  duplicate: ['Study', 'Study copy'],
  delete: [],
}
const titles = async (tool: Page) =>
  (await storedProjects(tool)).map((r) => r.title).sort()

const study = () => fullRow('a', { title: 'Study' })

// Takes the longest way through the app, so what was started before it is stored by now.
async function renameOther(p: Page) {
  await manage(p, 'Other')
  await field(p).fill('Changed')
  await button(p, 'Rename').click()
  await expect(card(p, 'Changed')).toBeVisible()
}
const other = () => fullRow('b', { title: 'Other', updatedAt: 1 })

const failNextWrite = (p: Page) =>
  p.evaluate(() => {
    const { put } = IDBObjectStore.prototype
    IDBObjectStore.prototype.put = () => {
      IDBObjectStore.prototype.put = put
      throw new DOMException('Full', 'QuotaExceededError')
    }
  })

// A library whose earlier project could not be moved at the start, so an action has to.
async function unmoved(p: Page, context: BrowserContext) {
  const tool = await outside(context)
  const file = [...projectFile('a', 'Study')]
  await createEarlierDatabase(tool, [
    { id: 'a', title: 'Study', updatedAt: 5, width: 40, height: 30, file },
  ])
  await p.addInitScript(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (value, ...rest) {
      if (this.name === 'files' && !('canMove' in window))
        throw new DOMException('No room', 'QuotaExceededError')
      return add.call(this, value, ...rest)
    }
  })
  // The start page lists projects once. A visit to the library would list them again
  // and could move this one before the action does.
  await p.goto('/')
  await expect(card(p, 'Study')).toBeVisible()
  await p.evaluate(() => Object.assign(window, { canMove: true }))
  return { tool, file }
}

test.describe('the steps of an action', () => {
  type Held = { release(): Promise<unknown> }
  const states: Record<
    string,
    {
      text: string
      action: Action
      closable: boolean
      reach(p: Page, context: BrowserContext): Promise<Held>
    }
  > = {
    checking: {
      text: 'Waiting for your browser’s storage…',
      action: 'rename',
      closable: true,
      async reach(p, context) {
        const tool = await seed(context, [study()])
        await openLibrary(p)
        await expect(card(p, 'Study')).toBeVisible()
        return { release: await holdProjectChanges(tool) }
      },
    },
    moving: {
      text: 'Updating how this project is stored…',
      action: 'rename',
      closable: true,
      async reach(p, context) {
        const { tool } = await unmoved(p, context)
        return { release: await holdProjectChanges(tool, 'moved') }
      },
    },
    preparing: {
      text: 'Preparing…',
      action: 'rename',
      closable: true,
      async reach(p, context) {
        await seed(context, [study()])
        await openLibrary(p)
        await expect(card(p, 'Study')).toBeVisible()
        return holdFileWork(p)
      },
    },
    storing: {
      text: 'Saving…',
      action: 'duplicate',
      closable: false,
      async reach(p, context) {
        const tool = await seed(context, [study()])
        await openLibrary(p)
        await expect(card(p, 'Study')).toBeVisible()
        return { release: await holdProjectChanges(tool, 'moved') }
      },
    },
    deleting: {
      text: 'Deleting…',
      action: 'delete',
      closable: false,
      async reach(p, context) {
        const tool = await seed(context, [study()])
        await openLibrary(p)
        await expect(card(p, 'Study')).toBeVisible()
        return { release: await holdProjectChanges(tool, 'moved') }
      },
    },
  }
  for (const [name, { text, action, reach }] of Object.entries(states))
    test(`are named without moving the dialog, and nothing else can start: ${name}`, async ({
      page: p,
      context,
    }) => {
      await p.setViewportSize({ width: 360, height: 740 })
      const held = await reach(p, context)
      await manage(p, 'Study')
      if (action === 'delete') {
        await button(p, 'Delete').click()
        await expect(button(p, 'Keep project')).toBeFocused()
      }
      const size = await box(p).boundingBox()
      if (action === 'delete') await button(p, 'Delete project').click()
      else await start[action](p)
      await expect(box(p).getByRole('status')).toHaveText(text)
      expect(await box(p).boundingBox()).toEqual(size)
      const blocked =
        action === 'delete'
          ? ['Delete project']
          : ['Rename', 'Duplicate', 'Export', 'Delete']
      for (const label of blocked)
        await expect(button(box(p), label)).toBeDisabled()
      await expect(title(p, 'Close dialog')).toBeEnabled()
      await held.release()
      await expect(p.getByRole('dialog')).toHaveCount(0)
    })

  for (const [name, { action, closable, reach }] of Object.entries(states))
    test(`end with the dialog only while nothing is stored: ${name}`, async ({
      page: p,
      context,
    }) => {
      const held = await reach(p, context)
      const tool = await outside(context)
      await manage(p, 'Study')
      await start[action](p)
      await expect(box(p).getByRole('status')).toHaveText(states[name].text)
      await p.keyboard.press('Escape')
      await expect(p.getByRole('dialog')).toHaveCount(0)
      await held.release()
      if (closable) {
        // A later change shows that the closed one would have been stored by now.
        await manage(p, 'Study')
        await expect(button(box(p), 'Duplicate')).toBeEnabled()
        await button(p, 'Duplicate').click()
        await expect(card(p, 'Study copy')).toBeVisible()
        expect(await titles(tool)).toEqual(['Study', 'Study copy'])
      } else await expect.poll(() => titles(tool)).toEqual(RESULT[action])
    })

  // Deleting reads nothing first.
  for (const action of ['rename', 'duplicate'] as const)
    test(`that only read end after 10 s and never go on: ${action}`, async ({
      page: p,
      context,
    }) => {
      await p.clock.install()
      const tool = await seed(context, [study(), other()])
      const [before] = await storedProjects(tool)
      await openLibrary(p)
      await expect(card(p, 'Study')).toBeVisible()
      await manage(p, 'Study')
      const release = await holdProjectChanges(tool)
      await start[action](p)
      await p.clock.runFor(10100)
      await expect(alert(p)).toContainText('nothing was done')
      await release()
      await p.clock.runFor(1000)
      await expect(button(box(p), 'Delete')).toBeEnabled()
      await p.keyboard.press('Escape')
      await renameOther(p)
      expect(await titles(tool)).toEqual(['Changed', 'Study'])
      expect((await storedProjects(tool))[0]).toEqual(before)
    })
})

test.describe('a result that is not known yet', () => {
  for (const action of ACTIONS)
    test(`locks the project, and is stored and reported once: ${action}`, async ({
      page: p,
      context,
    }) => {
      await p.clock.install()
      const tool = await seed(context, [study()])
      await openLibrary(p)
      await manage(p, 'Study')
      const release = await holdProjectChanges(tool, 'moved')
      await start[action](p)
      // The request must have reached storage before the clock runs.
      await expect(box(p).getByRole('status')).toHaveText(/Saving…|Deleting…/)
      await p.clock.runFor(10100)
      await expect(alert(p)).toContainText(
        `does not know yet whether “Study” was ${DONE[action]}`,
      )
      await p.clock.runFor(8000)
      await expect(alert(p)).toHaveCount(0)
      await expect(box(p).getByRole('status')).toContainText(LOCKED)
      if (action === 'delete') {
        await expect(button(p, 'Delete project')).toBeDisabled()
        await keepProject(p)
      }
      for (const label of ['Duplicate', 'Delete'])
        await expect(button(box(p), label)).toBeDisabled()
      await expect(field(p)).not.toBeEditable()
      await p.keyboard.press('Escape')
      await release()
      await expect(p.locator('.toast')).toContainText(
        action === 'duplicate'
          ? '“Study copy” was added.'
          : `“Study” was ${DONE[action]}.`,
      )
      await expect(names(p)).toHaveText([...RESULT[action]].reverse())
      expect(await titles(tool)).toEqual(RESULT[action])
      await p.clock.runFor(8000)
      await expect(p.locator('.toast')).toHaveCount(0)
    })

  for (const action of ACTIONS)
    test(`can still turn out as a failure: ${action}`, async ({
      page: p,
      context,
    }) => {
      await p.clock.install()
      const tool = await seed(context, [study()])
      const before = await databaseContent(tool)
      await openLibrary(p)
      await manage(p, 'Study')
      const release = await holdProjectChanges(tool, 'moved')
      await start[action](p)
      await expect(box(p).getByRole('status')).toHaveText(/Saving…|Deleting…/)
      await p.clock.runFor(10100)
      await expect(alert(p)).toContainText('does not know yet')
      await p.evaluate(() => {
        for (const name of ['put', 'add', 'delete'] as const)
          IDBObjectStore.prototype[name] = () => {
            throw new DOMException('Full', 'QuotaExceededError')
          }
      })
      await p.keyboard.press('Escape')
      await release()
      await expect(p.locator('.toast')).toContainText(
        `“Study” was not ${DONE[action]}.`,
      )
      expect(await databaseContent(tool)).toEqual(before)
      await manage(p, 'Study')
      await expect(button(box(p), 'Duplicate')).toBeEnabled()
    })

  test('waits for other dialogs and leaves other work alone', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    const tool = await seed(context, [study()])
    await openLibrary(p)
    await card(p, 'Study').getByRole('button').first().click()
    await isSaved(p)
    await menu(p, 'Library')
    await manage(p, 'Study')
    const release = await holdProjectChanges(tool, 'moved')
    await start.rename(p)
    await expect(box(p).getByRole('status')).toHaveText('Saving…')
    await p.clock.runFor(10100)
    await expect(alert(p)).toContainText('does not know yet')
    await p.keyboard.press('Escape')
    await p.clock.runFor(8000)
    // Needs no storage, which is still busy.
    await button(p, 'New canvas').click()
    await field(p).fill('Other')
    await button(p, 'Create canvas').click()
    await expect(button(p, 'Other')).toBeVisible()
    await title(p, 'Studio menu').click()
    await release()
    // The tab shows the result while the dialog about the other project stays.
    await expect(button(p, 'Renamed')).toBeAttached()
    await expect(dialog(p, 'Studio menu')).toBeVisible()
    await expect(p.getByText('was renamed')).toHaveCount(0)
    await expect(p.getByLabel('Document title')).toHaveValue('Other')
    await p.keyboard.press('Escape')
    await expect(p.getByText('“Study” was renamed.')).toBeVisible()
    await draw(p)
    await p.clock.runFor(2000)
    await isSaved(p)
    expect(await titles(tool)).toEqual(['Other', 'Renamed'])
  })

  test('is found out by reloading, and nothing is repeated', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    const tool = await seed(context, [study()])
    await openLibrary(p)
    await manage(p, 'Study')
    const release = await holdProjectChanges(tool)
    await button(p, 'Delete').click()
    await button(p, 'Delete project').click()
    await expect(box(p).getByRole('status')).toHaveText('Deleting…')
    await p.clock.runFor(10100)
    await expect(alert(p)).toContainText('does not know yet')
    await openLibrary(p)
    // No card, so no action either.
    await expect(p.getByText('Opening library…')).toBeVisible()
    await expect(p.getByRole('article')).toHaveCount(0)
    await release()
    const stored = await titles(tool)
    await expect(p.getByText('Opening library…')).toHaveCount(0)
    await expect(names(p)).toHaveText(stored)
    await expect(p.locator('.toast')).toHaveCount(0)
  })
})

test('an action that ends leaves a dialog alone that was opened since', async ({
  page: p,
  context,
}) => {
  const tool = await seed(context, [
    study(),
    row('b', { title: 'Other', updatedAt: 1 }),
  ])
  await openLibrary(p)
  await manage(p, 'Study')
  const release = await holdProjectChanges(tool, 'moved')
  await start.duplicate(p)
  await expect(box(p).getByRole('status')).toHaveText('Saving…')
  await p.keyboard.press('Escape')
  await manage(p, 'Other')
  await field(p).fill('Half typed')
  await release()
  await expect(names(p)).toHaveCount(3)
  await expect(box(p)).toBeVisible()
  await expect(field(p)).toHaveValue('Half typed')
})

for (const action of ACTIONS)
  test(`an action does not start while an earlier save has no answer: ${action}`, async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    const tool = await seed(context, [study(), other()])
    await openProject(p, 'Study')
    const release = await holdProjectChanges(tool, 'moved')
    await draw(p)
    await p.clock.runFor(1500)
    await expect(status(p)).toHaveText('Saving…')
    await p.clock.runFor(10500)
    await menu(p, 'Library')
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await manage(p, 'Study')
    await start[action](p)
    await expect(box(p).getByRole('status')).toHaveText(
      'Waiting for your browser’s storage…',
    )
    await p.clock.runFor(10100)
    await expect(alert(p)).toContainText(
      `has not confirmed the last save of this project yet. It was not ${DONE[action]}.`,
    )
    await p.keyboard.press('Escape')
    await release()
    await expect
      .poll(async () => (await storedProjects(tool))[0].revision)
      .not.toBe('first')
    await p.clock.runFor(1000)
    await renameOther(p)
    expect(await titles(tool)).toEqual(['Changed', 'Study'])
  })

test.describe('moving a project of an earlier version', () => {
  for (const [way, action] of [
    ['closing the dialog', 'rename'],
    ['silence', 'rename'],
    ['silence', 'duplicate'],
    ['silence', 'delete'],
  ] as const)
    test(`goes on after ${way}, without the action: ${action}`, async ({
      page: p,
      context,
    }) => {
      await p.clock.install()
      const { tool, file } = await unmoved(p, context)
      await manage(p, 'Study')
      const release = await holdProjectChanges(tool, 'moved')
      await start[action](p)
      await expect(box(p).getByRole('status')).toHaveText(
        'Updating how this project is stored…',
      )
      if (way === 'silence') {
        await p.clock.runFor(10100)
        await expect(alert(p)).toContainText(
          `has not confirmed yet that “Study” was moved to the current library. It was not ${DONE[action]}.`,
        )
        await expect(p.getByText('nothing was done')).toHaveCount(0)
        await p.clock.runFor(8000)
        if (action === 'delete') await keepProject(p)
      } else {
        await p.keyboard.press('Escape')
        await manage(p, 'Study')
      }
      await expect(box(p).getByRole('status')).toContainText(LOCKED)
      await expect(button(box(p), 'Duplicate')).toBeDisabled()
      await release()
      await expect(button(box(p), 'Duplicate')).toBeEnabled()
      const content = await databaseContent(tool)
      expect(content.projects).toEqual([])
      expect(content.moved).toEqual(['a'])
      expect(content.files).toEqual([{ id: 'a', file }])
      expect(content.entries).toMatchObject([{ title: 'Study', updatedAt: 5 }])
      expect(content.entries).toHaveLength(1)
    })
})

test.describe('a project an earlier version saved again before it was moved', () => {
  // The library still shows the state of the start.
  async function savedAgain(p: Page, context: BrowserContext) {
    const { tool } = await unmoved(p, context)
    const file = [...projectFile('a', 'Newer')]
    await saveAsEarlierVersion(tool, {
      id: 'a',
      title: 'Newer',
      updatedAt: 9,
      file,
    })
    await manage(p, 'Study')
    return { tool, file }
  }
  const expectKept = async (tool: Page, file: number[]) =>
    expect(await storedProjects(tool)).toMatchObject([
      { id: 'a', title: 'Newer', updatedAt: 9, file },
    ])

  test('is only deleted after a new question', async ({ page: p, context }) => {
    const { tool, file } = await savedAgain(p, context)
    await confirmDelete(p)
    await expect(box(p)).toContainText('“Newer” was changed in another tab')
    await expectKept(tool, file)
    await button(p, 'Delete project').click()
    await expect(card(p, 'Newer')).toHaveCount(0)
    expect(await storedProjects(tool)).toEqual([])
  })

  test('is asked about again when the move was answered late', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    const { tool, file } = await savedAgain(p, context)
    const release = await holdProjectChanges(tool, 'moved')
    await confirmDelete(p)
    await expect(box(p).getByRole('status')).toHaveText(
      'Updating how this project is stored…',
    )
    await p.clock.runFor(10100)
    await expect(alert(p)).toContainText('It was not deleted.')
    await release()
    await expect(box(p)).toContainText('“Newer” was changed in another tab')
    await expectKept(tool, file)
  })

  test('is not renamed', async ({ page: p, context }) => {
    const { tool, file } = await savedAgain(p, context)
    await start.rename(p)
    await expect(alert(p)).toContainText('It was not renamed')
    await expectKept(tool, file)
  })
})

test('a project deleted while the library tries to move it stays away', async ({
  page: p,
  context,
}) => {
  await unmoved(p, context)
  await p.evaluate(() => Reflect.deleteProperty(window, 'canMove'))
  const read = await holdNextRead(p, 'projects')
  await p
    .getByRole('navigation', { name: 'Pages' })
    .getByRole('button', { name: 'Library', exact: true })
    .click()
  await read.asked()
  await p.evaluate(() => Object.assign(window, { canMove: true }))
  await manage(p, 'Study')
  await confirmDelete(p)
  await expect(card(p, 'Study')).toHaveCount(0)
  const appeared = await recordCards(p)
  await read.release()
  await p.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  )
  expect(await appeared()).toEqual([])
})

test('a message is not taken for the result of something else', async ({
  page: p,
  context,
}) => {
  const tool = await seed(context, [study(), fullRow('b', { title: 'Other' })])
  await p.clock.install()
  await openLibrary(p)
  await expect(names(p)).toHaveCount(2)
  // From here on, no message disappears by itself.
  await p.clock.pauseAt(Date.now() + 60_000)
  await manage(p, 'Study')
  await failNextWrite(p)
  await start.rename(p)
  await expect(alert(p)).toContainText('storage full')
  await p.keyboard.press('Escape')
  await manage(p, 'Other')
  await expect(alert(p)).toHaveCount(0)

  await failNextWrite(p)
  await start.rename(p)
  await expect(alert(p)).toContainText('storage full')
  const release = await holdProjectChanges(tool, 'moved')
  await button(p, 'Rename').click()
  await expect(box(p).getByRole('status')).toHaveText('Saving…')
  await expect(alert(p)).toHaveCount(0)
  await release()
  await expect(card(p, 'Renamed')).toBeVisible()
})

test.describe('names', () => {
  test('are cleaned, limited and shown as text', async ({
    page: p,
    context,
  }) => {
    const long = 'n'.repeat(130)
    const tool = await seed(context, [
      study(),
      fullRow('long', { title: long, updatedAt: 1 }),
    ])
    const before = await databaseContent(tool)
    await openLibrary(p)
    await manage(p, 'Study')
    const rename = button(box(p), 'Rename')
    await expect(rename).toBeDisabled()
    for (const same of ['', '   ', ' Study  ']) {
      await field(p).fill(same)
      await expect(rename).toBeDisabled()
      await field(p).press('Enter')
    }
    // Closing discards what was typed.
    await field(p).fill('Typed')
    await p.keyboard.press('Escape')
    await manage(p, 'Study')
    await expect(field(p)).toHaveValue('Study')
    await p.keyboard.press('Escape')
    expect(await databaseContent(tool)).toEqual(before)

    let last = 'Study'
    for (const [typed, stored] of [
      ['  Two   words ', 'Two words'],
      ['Cafe\u0301', 'Caf\u00e9'],
      ['👩‍🎨 日本語', '👩‍🎨 日本語'],
      ['<img src=x onerror="alert(1)">', '<img src=x onerror="alert(1)">'],
    ]) {
      await manage(p, last)
      await field(p).fill(typed)
      await field(p).press('Enter')
      await expect(card(p, stored)).toBeVisible()
      const now = (await storedProjects(tool)).find((r) => r.id === 'a')!
      expect(now.title).toBe(stored)
      expect(contentOf(now.file).title).toBe(stored)
      last = stored
    }
    // Two projects may share a name, and typing stops at the limit.
    await manage(p, long)
    await expect(field(p)).toHaveValue(long)
    await field(p).fill('')
    await field(p).pressSequentially('m'.repeat(103))
    await expect(field(p)).toHaveValue('m'.repeat(100))
    await field(p).fill(last)
    await field(p).press('Enter')
    await expect(names(p)).toHaveText([last, last])
  })

  test('reach the card, the document tab, the entry and the file', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [study()])
    const [before] = await storedProjects(tool)
    await openProject(p, 'Study')
    await menu(p, 'Library')
    await manage(p, 'Study')
    await start.rename(p)
    await expect(card(p, 'Renamed')).toBeVisible()
    const [now] = await storedProjects(tool)
    expect(now).toMatchObject({ id: 'a', title: 'Renamed' })
    expect(now.updatedAt).toBeGreaterThan(before.updatedAt)
    expect(contentOf(now.file)).toEqual({
      ...contentOf(before.file),
      title: 'Renamed',
    })
    await openLibrary(p)
    await expect(names(p)).toHaveText(['Renamed'])
  })

  test('do not change on an older version or a damaged project', async ({
    page: p,
    context,
  }) => {
    const OLD = Date.UTC(2020, 0, 2, 12)
    const tool = await seed(context, [
      study(),
      row('broken', { title: 'Broken', updatedAt: OLD, file: [1, 2, 3] }),
    ])
    const damaged = await storedProjects(tool)
    await openLibrary(p)
    await manage(p, 'Broken')
    await start.rename(p)
    await expect(alert(p)).toBeVisible()
    await expect(alert(p)).toContainText(/damaged|not an Inkspace project/i)
    await p.keyboard.press('Escape')
    await expect(card(p, 'Broken')).toContainText('1/2/2020')
    expect(await storedProjects(tool)).toEqual(damaged)

    await manage(p, 'Study')
    const q = await context.newPage()
    await openLibrary(q)
    await manage(q, 'Study')
    await field(q).fill('Newer')
    await field(q).press('Enter')
    await expect(card(q, 'Newer')).toBeVisible()
    const before = await storedProjects(tool)
    await start.rename(p)
    await expect(alert(p)).toHaveText(
      'This project was changed in another tab. It was not renamed.',
    )
    // The name it has now, for a new decision.
    await expect(field(p)).toHaveValue('Newer')
    expect(await storedProjects(tool)).toEqual(before)
    await field(p).fill('Decided again')
    await field(p).press('Enter')
    await expect(card(p, 'Decided again')).toBeVisible()
  })

  test('keep a picture that was repaired while the file was prepared', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [
      fullRow('a', { title: 'Study', preview: damagedPicture }),
    ])
    await openLibrary(p)
    await manage(p, 'Study')
    const work = await holdFileWork(p)
    await start.rename(p)
    await work.started()
    const q = await context.newPage()
    await openProject(q, 'Study')
    await expect
      .poll(async () => (await storedProjects(tool))[0].preview)
      .not.toBe(damagedPicture)
    const [repaired] = await storedProjects(tool)
    await work.release()
    await expect(card(p, 'Renamed')).toBeVisible()
    expect((await storedProjects(tool))[0]).toMatchObject({
      title: 'Renamed',
      preview: repaired.preview,
    })
  })
})

test.describe('dates', () => {
  test('on a card change only after a change was stored', async ({
    page: p,
    context,
  }) => {
    const OLD = Date.UTC(2020, 0, 2, 12)
    const tool = await seed(context, [
      fullRow('a', { title: 'Study', updatedAt: OLD }),
    ])
    await openLibrary(p)
    await manage(p, 'Study')
    let release = await holdProjectChanges(tool, 'moved')
    await start.rename(p)
    await expect(box(p).getByRole('status')).toHaveText('Saving…')
    await expect(card(p, 'Study')).toContainText('1/2/2020')
    await failNextWrite(p)
    await release()
    await expect(alert(p)).toContainText('storage full')
    await expect(card(p, 'Study')).toContainText('1/2/2020')
    release = await holdProjectChanges(tool, 'moved')
    await button(p, 'Rename').click()
    await expect(box(p).getByRole('status')).toHaveText('Saving…')
    await expect(card(p, 'Study')).toContainText('1/2/2020')
    await release()
    await expect(card(p, 'Renamed')).toBeVisible()
    await expect(card(p, 'Renamed')).not.toContainText('2020')
  })
})

test.describe('copies', () => {
  test('hold the same bytes and live on their own', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [
      fullRow('a', { title: 'Study' }, { cloudId: 'cloud-a' }),
    ])
    const [original] = await storedProjects(tool)
    await countWork(p)
    await openLibrary(p)
    await manage(p, 'Study')
    const used = await workOf(p, async () => {
      await start.duplicate(p)
      await expect(card(p, 'Study copy')).toBeVisible()
    })
    // Nothing is unpacked, packed or drawn.
    expect(used).toEqual({ entries: 1, writes: 1 })
    const find = async (id: string) =>
      (await storedProjects(tool)).find((r) => r.id === id)!
    const copy = (await storedProjects(tool)).find((r) => r.id !== 'a')!
    expect(copy).toEqual({
      ...original,
      id: copy.id,
      revision: copy.revision,
      title: 'Study copy',
      updatedAt: copy.updatedAt,
    })
    expect(copy.revision).not.toBe(original.revision)
    expect(copy.updatedAt).toBeGreaterThan(original.updatedAt)

    await manage(p, 'Study copy')
    const exported = await downloadFrom(p, () => button(p, 'Export').click())
    expect(exported.suggestedFilename()).toBe('Study copy.inkproj')
    expect([...(await bytesOf(exported))]).toEqual(original.file)
    await p.keyboard.press('Escape')

    await openProject(p, 'Study copy')
    await draw(p)
    await isSaved(p)
    expect(await find('a')).toEqual(original)
    const drawn = await find(copy.id)
    const content = contentOf(drawn.file)
    expect(content).toMatchObject({ id: copy.id, title: 'Study copy' })
    expect(content.cloudId).toBeUndefined()

    await menu(p, 'Library')
    await manage(p, 'Study')
    await start.rename(p)
    await expect(card(p, 'Renamed')).toBeVisible()
    expect(await find(copy.id)).toEqual(drawn)
    await manage(p, 'Renamed')
    await confirmDelete(p)
    await expect(names(p)).toHaveText(['Study copy'])
    expect(await storedProjects(tool)).toEqual([drawn])
  })

  test('are made of what is stored, not of what the library shows', async ({
    page: p,
    context,
  }) => {
    // Without messages, this library does not notice the later save.
    await p.addInitScript(() =>
      Reflect.deleteProperty(window, 'BroadcastChannel'),
    )
    const tool = await seed(context, [study()])
    await openLibrary(p)
    await expect(card(p, 'Study')).toBeVisible()
    const q = await context.newPage()
    await openProject(q, 'Study')
    await draw(q)
    await isSaved(q)
    const [saved] = await storedProjects(tool)
    expect(saved.revision).not.toBe('first')
    await manage(p, 'Study')
    await start.duplicate(p)
    await expect(card(p, 'Study copy')).toBeVisible()
    const copy = (await storedProjects(tool)).find((r) => r.id !== 'a')!
    expect(copy.file).toEqual(saved.file)
    expect(copy.preview).toBe(saved.preview)
  })

  test('continue the series of names', async ({ page: p, context }) => {
    const long = 'n'.repeat(100)
    await seed(context, [study(), fullRow('l', { title: long, updatedAt: 1 })])
    await openLibrary(p)
    for (const [from, to] of [
      ['Study', 'Study copy'],
      ['Study', 'Study copy 2'],
      ['Study copy', 'Study copy 3'],
      [long, 'n'.repeat(95) + ' copy'],
    ]) {
      await manage(p, from)
      await start.duplicate(p)
      await expect(card(p, to)).toHaveCount(1)
      await expect(p.getByRole('dialog')).toHaveCount(0)
    }
  })

  test('hold the last stored version when newer changes cannot be saved', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [study()])
    const [before] = await storedProjects(tool)
    await openProject(p, 'Study')
    await p.evaluate(() => {
      IDBObjectStore.prototype.put = () => {
        throw new DOMException('Full', 'QuotaExceededError')
      }
    })
    await draw(p)
    await menu(p, 'Library')
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await manage(p, 'Study')
    await start.duplicate(p)
    await expect(card(p, 'Study copy')).toBeVisible()
    for (const { file } of await storedProjects(tool))
      expect(file).toEqual(before.file)
  })

  test('of projects that cannot be opened normally keep every byte', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [
      row('unreadable', { file: [1, 2, 3], updatedAt: 3 }),
      fullRow('newer', { updatedAt: 2 }, { version: 2 }),
      fullRow('unknown', { updatedAt: 1 }, { palette: ['#123456'] }),
    ])
    const before = await storedProjects(tool)
    await openLibrary(p)
    const questions: string[] = []
    p.on('dialog', (question) => {
      questions.push(question.message())
      return question.dismiss()
    })
    // How the library answers when this project is opened.
    const answer = async (name: string) => {
      questions.length = 0
      await card(p, name).getByRole('button').first().click()
      if (name.startsWith('unknown')) {
        await expect.poll(() => questions.length).toBe(1)
        return questions[0]
      }
      const text = await p.getByText('You can still export it').innerText()
      await openLibrary(p)
      return text
    }
    for (const { id, file } of before) {
      await manage(p, id)
      await start.duplicate(p)
      await expect(card(p, id + ' copy')).toBeVisible()
      const copy = (await storedProjects(tool)).find(
        (r) => r.title === id + ' copy',
      )!
      expect(copy.file).toEqual(file)
      expect(await answer(id + ' copy')).toBe(await answer(id))
    }
  })

  for (const source of ['Samples', 'Mock cloud'])
    test(`can be made of ${source}, or cancelled while they are prepared`, async ({
      page: p,
      context,
    }) => {
      const tool = await seed(context, [study()])
      await openLibrary(p)
      if (source === 'Mock cloud') {
        await button(p, 'Sign in').click()
        await p.getByLabel('Email').fill('artist@example.com')
        await button(p, 'Sign in to demo').click()
        await expect(p.getByRole('dialog')).toContainText('Demo account')
        await p.keyboard.press('Escape')
      }
      await button(p, source).click()
      const image = await holdImage(p, '/1.jpg')
      await manage(p, 'Red Fuji')
      await start.duplicate(p)
      await image.asked()
      await expect(box(p).getByRole('status')).toHaveText('Preparing…')
      await p.keyboard.press('Escape')
      await image.release()
      await manage(p, 'Red Fuji')
      await start.duplicate(p)
      await expect(p.getByRole('dialog')).toHaveCount(0, { timeout: 15000 })
      await button(p, 'Local').click()
      await expect(names(p)).toHaveText(['Red Fuji copy', 'Study'])
      const copies = (await storedProjects(tool)).filter((r) => r.id !== 'a')
      expect(copies).toHaveLength(1)
      const content = contentOf(copies[0].file)
      expect(content).toMatchObject({
        id: copies[0].id,
        title: 'Red Fuji copy',
      })
      expect(content.cloudId).toBeUndefined()
      await openProject(p, 'Red Fuji copy')
    })

  test('are not made without room, and the original stays', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [study()])
    const before = await databaseContent(tool)
    await openLibrary(p)
    await p.evaluate(() => {
      const { add } = IDBObjectStore.prototype
      IDBObjectStore.prototype.add = function (value, ...rest) {
        if (this.name === 'files')
          throw new DOMException('Full', 'QuotaExceededError')
        return add.call(this, value, ...rest)
      }
    })
    await manage(p, 'Study')
    await start.duplicate(p)
    await expect(alert(p)).toContainText('storage full')
    await p.keyboard.press('Escape')
    await expect(names(p)).toHaveText(['Study'])
    expect(await databaseContent(tool)).toEqual(before)
  })
})

test.describe('deleting', () => {
  test('asks with the name, and does nothing without a clear yes', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [study()])
    const before = await databaseContent(tool)
    await openLibrary(p)
    await manage(p, 'Study')
    await button(p, 'Delete').click()
    await expect(box(p)).toContainText(
      'Delete “Study”? It will be removed from this browser, and this cannot be undone.',
    )
    await expect(button(p, 'Keep project')).toBeFocused()
    await p.keyboard.press('Enter')
    await expect(field(p)).toBeVisible()
    await button(p, 'Delete').click()
    await p.keyboard.press('Escape')
    await expect(p.getByText('cannot be undone')).toHaveCount(0)
    expect(await databaseContent(tool)).toEqual(before)
  })

  test('asks again about a newer version, and then deletes it', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [study()])
    await openLibrary(p)
    await manage(p, 'Study')
    const q = await context.newPage()
    await openLibrary(q)
    await manage(q, 'Study')
    await field(q).fill('Newer')
    await field(q).press('Enter')
    await expect(card(q, 'Newer')).toBeVisible()
    const before = await databaseContent(tool)
    await confirmDelete(p)
    const date = await p.evaluate(
      (time) => new Date(time).toLocaleString(),
      before.entries[0].updatedAt,
    )
    await expect(box(p)).toContainText(
      `“Newer” was changed in another tab on ${date}. Delete this newer version?`,
    )
    await expect(button(p, 'Keep project')).toBeFocused()
    expect(await databaseContent(tool)).toEqual(before)
    await button(p, 'Delete project').click()
    await expect(p.getByRole('article')).toHaveCount(0)
    const after = await databaseContent(tool)
    expect([after.entries, after.files]).toEqual([[], []])
  })

  test('is not confirmed by the second half of a double click', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [study()])
    await openLibrary(p)
    await manage(p, 'Study')
    const q = await context.newPage()
    await openLibrary(q)
    await manage(q, 'Study')
    await start.rename(q)
    await expect(card(q, 'Renamed')).toBeVisible()
    const before = await databaseContent(tool)
    await confirmDelete(p)
    await expect(p.getByText('Delete this newer version?')).toBeVisible()
    await button(p, 'Delete project').hover()
    await p.mouse.down({ clickCount: 2 })
    await p.mouse.up({ clickCount: 2 })
    // The question is answered by a click of its own.
    await button(p, 'Keep project').click()
    await expect(field(p)).toHaveValue('Renamed')
    expect(await databaseContent(tool)).toEqual(before)
    await confirmDelete(p)
    await expect(p.getByRole('article')).toHaveCount(0)
  })

  test('closes the document tab, and nothing brings the project back', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [
      study(),
      fullRow('b', { title: 'Other', updatedAt: 1 }),
    ])
    const q = await context.newPage()
    await openProject(q, 'Study')
    await openLibrary(p)
    for (const name of ['Study', 'Other']) {
      await card(p, name).getByRole('button').first().click()
      await expect(title(p, 'Close ' + name)).toBeVisible()
      await isSaved(p)
      await menu(p, 'Library')
    }
    await expect(card(p, 'Study')).toContainText('Open')
    await manage(p, 'Study')
    await confirmDelete(p)
    await expect(names(p)).toHaveText(['Other'])
    await draw(q)
    await expect(status(q)).toHaveText('Project deleted', {
      timeout: 10000,
    })
    await card(p, 'Other').getByRole('button').first().click()
    await expect(canvas(p)).toBeVisible()
    await expect(title(p, 'Close Other')).toBeVisible()
    await expect(title(p, 'Close Study')).toHaveCount(0)
    await openLibrary(p)
    await expect(names(p)).toHaveText(['Other'])
    expect((await databaseContent(tool)).files.map((f) => f.id)).toEqual(['b'])
  })
})

test('a newer database is not changed by a copy or a repaired picture', async ({
  page: p,
  context,
}) => {
  const tool = await seed(context, [
    fullRow('a', { title: 'Study', preview: damagedPicture }),
  ])
  await tool.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('inkspace-local', 30)
        open.onsuccess = () => {
          open.result.close()
          resolve()
        }
      }),
  )
  const before = await databaseContent(tool)
  await openLibrary(p)
  await manage(p, 'Study')
  await start.duplicate(p)
  await expect(alert(p)).toContainText('updated in another tab')
  await p.keyboard.press('Escape')
  await openCardAndWait(p)
  expect(await databaseContent(tool)).toEqual(before)
})
async function openCardAndWait(p: Page) {
  await card(p, 'Study').getByRole('button').first().click()
  await isSaved(p)
  // Two frames after the picture was looked at, a repair would have been requested.
  await p.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  )
}

test.describe('two tabs at the same moment', () => {
  type Change = 'save' | 'rename' | 'delete' | 'duplicate' | 'repair'
  const changes: Record<
    Change,
    { prepare(p: Page): Promise<unknown>; start(p: Page): Promise<unknown> }
  > = {
    save: {
      prepare: (p) => openProject(p, 'Study'),
      async start(p) {
        await draw(p)
        await expect(status(p)).toHaveText('Saving…', { timeout: 5000 })
      },
    },
    rename: { prepare: openActions, start: start.rename },
    duplicate: { prepare: openActions, start: start.duplicate },
    delete: { prepare: openActions, start: start.delete },
    // Opens the project and stops before its picture is replaced.
    repair: {
      async prepare(p) {
        await openLibrary(p)
        const check = await holdImage(p, ',AAAA')
        await card(p, 'Study').getByRole('button').first().click()
        await check.asked()
      },
      start: (p) =>
        p.evaluate(() =>
          (
            window as unknown as { heldImage: { release(): void } }
          ).heldImage.release(),
        ),
    },
  }
  async function openActions(p: Page) {
    await openLibrary(p)
    await manage(p, 'Study')
  }
  // Pairs without a duplicate or a repair are in the specs about project storage.
  const all: Change[] = ['save', 'rename', 'delete', 'duplicate', 'repair']
  const pairs = all.flatMap((first) =>
    all
      .filter((second) =>
        [first, second].some((c) => c === 'duplicate' || c === 'repair'),
      )
      .map((second) => [first, second] as const),
  )
  for (const [first, second] of pairs)
    test(`${first}, then ${second}`, async ({ page: p, context }) => {
      const tool = await seed(context, [
        fullRow('a', { title: 'Study', preview: damagedPicture }),
      ])
      const [start] = await storedProjects(tool)
      const q = await context.newPage()
      // Only the pairs with a repair keep the damaged picture until then.
      for (const [page, change] of [
        [p, first],
        [q, second],
      ] as const)
        if (change === 'save') await holdImageFromStart(page)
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

      const both: Change[] = [first, second]
      const copies = both.filter((c) => c === 'duplicate').length
      const deleted = both.includes('delete')
      const copiesStay = first === 'delete' ? 0 : copies
      await expect
        .poll(async () => (await storedProjects(tool)).length)
        .toBe((deleted ? 0 : 1) + copiesStay)
      if (first === 'delete' && second === 'duplicate')
        await expect(q.getByText('It was not duplicated')).toBeVisible()

      const own = async () =>
        (await storedProjects(tool)).find((r) => r.id === 'a')
      if (!deleted) {
        if (both.includes('rename'))
          await expect.poll(async () => (await own())?.title).toBe('Renamed')
        if (both.includes('save'))
          await expect
            .poll(async () => (await own())?.revision)
            .not.toBe('first')
        // A repair is dropped after a rename, and otherwise a good picture is there.
        if (both.includes('repair')) {
          if (first === 'rename')
            expect((await own())!.preview).toBe(damagedPicture)
          else
            await expect
              .poll(async () => (await own())!.preview)
              .not.toBe(damagedPicture)
        }
        const now = (await own())!
        expect(contentOf(now.file).title).toBe(now.title)
        if (!both.includes('save') && !both.includes('rename'))
          expect(now).toEqual({ ...start, preview: now.preview })
      }
      const made = (await storedProjects(tool)).filter((r) => r.id !== 'a')
      if (made.length === 2)
        expect(made.map((r) => r.title).sort()).toEqual([
          'Study copy',
          expect.stringMatching(/^Study copy( 2)?$/),
        ])
      if (made.length !== 1) return
      const [copy] = made
      // The copy holds the state that was stored when it was made.
      const source = first === 'duplicate' || first === 'repair' ? start : null
      expect(copy.title).toBe(
        first === 'rename' ? 'Renamed copy' : 'Study copy',
      )
      if (source) expect(copy.file).toEqual(source.file)
      else expect(copy.file).toEqual((await own())!.file)
      if (first === 'duplicate') expect(copy.preview).toBe(damagedPicture)
      else expect(copy.preview).toBe((await own())!.preview)
    })
  async function holdImageFromStart(p: Page) {
    await p.addInitScript(() => {
      const { decode } = HTMLImageElement.prototype
      HTMLImageElement.prototype.decode = function () {
        // Never answers, so this tab repairs nothing by itself.
        return this.src.endsWith(',AAAA') && !this.isConnected
          ? new Promise(() => {})
          : decode.call(this)
      }
    })
  }
})
