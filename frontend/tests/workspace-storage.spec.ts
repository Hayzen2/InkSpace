// Several open documents and their stored projects: saves in turn, late answers, and
// changes that come from other tabs.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import {
  countWork,
  nextFrames,
  setHidden,
  watchTimers,
  workOf,
} from './test-support/library-probes'
import { projectFile, seed } from './test-support/library-projects'
import {
  changeElsewhere,
  closeTab,
  fillStorage,
  goToLibrary,
  holdLayerImages,
  holdPacking,
  isActive,
  largeRow,
  names,
  newCanvas,
  notSavedQuestion,
  openCard,
  openProjects,
  states,
  strip,
  switchTo,
  tab,
  YELLOW,
  unsavedQuestion,
  picture,
  showsPicture,
} from './test-support/open-documents'
import {
  holdProjectChanges,
  storedProjects,
  storeProject,
} from './test-support/project-database'
import {
  button,
  bytesOf,
  card,
  chooseFile,
  confirmDelete,
  contentOf,
  dialog,
  draw,
  isSaved,
  manage,
  menu,
  openLibrary,
  status,
  title,
} from './test-support/studio-actions'

const errors: string[] = []
test.beforeEach(({ context }) => {
  errors.length = 0
  context.on('weberror', (e) => errors.push(e.error().message))
})
test.afterEach(() => expect(errors).toEqual([]))

const conflict = (p: Page) => dialog(p, 'Changed in another tab')
const background = (file: number[]) => contentOf(file).background
const layerName = (file: number[]) => contentOf(file).layers[0].name
async function nameLayer(p: Page, name: string) {
  await p.getByLabel('Layer name').fill(name)
  await p.getByLabel('Layer name').blur()
}
// Opens large projects, whose files are packed in a worker.
async function openLarge(p: Page, context: BrowserContext, all: string[]) {
  const tool = await seed(
    context,
    all.map((name, index) => largeRow(name, { updatedAt: 100 - index })),
  )
  await openLibrary(p)
  for (const [index, name] of all.entries()) {
    if (index) await goToLibrary(p)
    await openCard(p, name)
    await isActive(p, name)
    await isSaved(p)
  }
  return tool
}

test.describe('another tab', () => {
  test('changes, renames and deletes projects, and every document keeps its work', async ({
    page: p,
    context,
  }) => {
    await countWork(p)
    const tool = await openProjects(p, context, ['A', 'B', 'C'], {
      autosave: false,
    })
    await switchTo(p, 'A')
    await draw(p)
    const a = await picture(p)
    await switchTo(p, 'B')
    const b = await picture(p)
    await switchTo(p, 'C')
    await draw(p)
    const c = await picture(p)

    const q = await context.newPage()
    await openLibrary(q)
    const work = await workOf(p, async () => {
      await manage(q, 'A')
      await q.getByLabel('Project name').fill('Renamed')
      await button(q, 'Rename').click()
      await expect(card(q, 'Renamed')).toBeVisible()
      for (const name of ['B', 'C']) {
        await manage(q, name)
        await confirmDelete(q)
        await expect(card(q, name)).toHaveCount(0)
      }
      await expect
        .poll(() => states(p))
        .toEqual([
          '1 of 3, changed in another tab',
          '2 of 3, project deleted',
          '3 of 3, project deleted',
        ])
    })
    // One entry for each message, and nothing else.
    expect(work).toEqual({ entries: 3 })
    await expect(status(p)).toHaveText('Project deleted')
    await expect(strip(p).locator('.marker.attention')).toHaveCount(3)
    expect(await names(p)).toEqual(['A', 'B', 'C'])
    await showsPicture(p, c)
    await expect(title(p, 'Undo')).toBeEnabled()
    await switchTo(p, 'A')
    await showsPicture(p, a)
    await title(p, 'Undo').click()
    await expect(title(p, 'Redo')).toBeEnabled()
    await title(p, 'Redo').click()
    await expect(title(p, 'Undo')).toBeEnabled()
    await showsPicture(p, a)
    await switchTo(p, 'B')
    await showsPicture(p, b)

    // Nothing is stored over the other version or brings a project back.
    const stored = await storedProjects(tool)
    expect(stored.map((r) => r.title)).toEqual(['Renamed'])
    for (const name of ['A', 'B', 'C']) {
      await switchTo(p, name)
      await draw(p, 0.7)
      await menu(p, 'Save locally')
      await expect(p.getByRole('dialog')).toBeVisible()
      await p.keyboard.press('Escape')
    }
    expect(await storedProjects(tool)).toEqual(stored)
  })

  test('changes a project, and its open document is the one the library shows', async ({
    page: p,
    context,
  }) => {
    const tool = await openProjects(p, context, ['A', 'B'])
    await changeElsewhere(tool, 'B')
    await expect(status(p)).toHaveText('Changed in another tab')
    const shown = await picture(p)
    await switchTo(p, 'A')
    await goToLibrary(p)
    await openCard(p, 'B')
    await isActive(p, 'B')
    await showsPicture(p, shown)
    expect(await names(p)).toEqual(['A', 'B'])
  })

  test('stores a newer version that takes the place of the document', async ({
    page: p,
    context,
  }) => {
    const tool = await openProjects(p, context, ['A', 'B', 'C'])
    await switchTo(p, 'B')
    await changeElsewhere(tool, 'B')
    await draw(p)
    await expect(status(p)).toHaveText('Changed in another tab')
    const own = await picture(p)
    const openNewer = async (answer: boolean) => {
      p.once('dialog', (question) =>
        answer ? question.accept() : question.dismiss(),
      )
      await button(status(p), 'Changed in another tab').click()
      await button(conflict(p), 'Open the newer version').click()
    }
    await openNewer(false)
    await p.keyboard.press('Escape')
    await showsPicture(p, own)

    // Another document is chosen while the newer version loads.
    const image = await holdLayerImages(p)
    await openNewer(true)
    await image.asked()
    await p
      .getByRole('dialog')
      .count()
      .then((open) => (open ? p.keyboard.press('Escape') : undefined))
    await switchTo(p, 'A')
    await image.release()
    await switchTo(p, 'B')
    await showsPicture(p, own)
    await expect(title(p, 'Undo')).toBeEnabled()

    await openNewer(true)
    await isSaved(p)
    expect(await names(p)).toEqual(['A', 'B', 'C'])
    await isActive(p, 'B')
    await expect(title(p, 'Undo')).toBeDisabled()
    expect(await picture(p)).not.toBe(own)
    await draw(p)
    await isSaved(p)
    const row = (await storedProjects(tool)).find((r) => r.id === 'B')!
    expect(background(row.file)).toBe(YELLOW)
  })

  test('stores a newer version, and the user keeps the document while it loads', async ({
    page: p,
    context,
  }) => {
    const tool = await openProjects(p, context, ['A', 'B'])
    await changeElsewhere(tool, 'B')
    await draw(p)
    const own = await picture(p)
    await button(status(p), 'Changed in another tab').click()
    const image = await holdLayerImages(p)
    p.once('dialog', (question) => question.accept())
    await button(conflict(p), 'Open the newer version').click()
    await image.asked()
    // A copy would take the place that the newer version is about to take.
    await expect(button(conflict(p), 'Save as a copy')).toBeDisabled()
    await button(conflict(p), 'Keep drawing').click()
    await image.release()
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await draw(p, 0.7)
    await title(p, 'Undo').click()
    await expect(title(p, 'Redo')).toBeEnabled()
    await showsPicture(p, own)
    await expect(title(p, 'Undo')).toBeEnabled()
    await expect(status(p)).toHaveText('Changed in another tab')
  })

  test('stores a damaged version, and the document stays', async ({
    page: p,
    context,
  }) => {
    const tool = await openProjects(p, context, ['A'])
    await draw(p)
    await isSaved(p)
    await changeElsewhere(tool, 'A', { version: 'x' })
    await expect(status(p)).toHaveText('Changed in another tab')
    const own = await picture(p)
    p.once('dialog', (question) => question.accept())
    await button(status(p), 'Changed in another tab').click()
    await button(conflict(p), 'Open the newer version').click()
    await expect(conflict(p)).toContainText('not a valid Inkspace project')
    await p.keyboard.press('Escape')
    await showsPicture(p, own)
    await expect(title(p, 'Undo')).toBeEnabled()
    await expect(status(p)).toHaveText('Changed in another tab')
  })
})

test('a copy takes the place of its document, also when another one is shown', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B', 'C'])
  await switchTo(p, 'A')
  await changeElsewhere(tool, 'A')
  await draw(p)
  await expect(status(p)).toHaveText('Changed in another tab')
  const own = await picture(p)
  const release = await holdProjectChanges(tool, 'moved')
  await button(status(p), 'Changed in another tab').click()
  await button(conflict(p), 'Save as a copy').click()
  await expect(button(conflict(p), 'Saving…')).toBeVisible()
  await p.keyboard.press('Escape')
  await switchTo(p, 'B')
  await release()
  await expect.poll(() => names(p)).toEqual(['A copy', 'B', 'C'])
  await isActive(p, 'B')
  await expect(status(p)).toHaveText('Saved locally')
  await switchTo(p, 'A copy')
  await showsPicture(p, own)
  await expect(title(p, 'Undo')).toBeEnabled()
  const rows = await storedProjects(tool)
  expect(rows.find((r) => r.id === 'A')!.revision).toBe('elsewhere')
  expect(rows).toHaveLength(4)
})

test.describe('saving', () => {
  test('goes one by one, and each project gets its own latest content', async ({
    page: p,
    context,
  }) => {
    const all = ['A', 'B', 'C', 'D']
    const timers = await watchTimers(p)
    const tool = await openLarge(p, context, all)
    const packing = await holdPacking(p)
    for (const name of all) {
      await switchTo(p, name)
      await nameLayer(p, 'First ' + name)
    }
    await packing.started(1)
    // Changed again while the save waits for its turn.
    await switchTo(p, 'B')
    await nameLayer(p, 'Last B')
    await switchTo(p, 'D')
    // Every document has asked for its save now.
    await timers.ended()
    await nextFrames(p)
    expect(await packing.counts()).toEqual({ started: 1, running: 1, most: 1 })
    expect((await states(p)).every((s) => s!.includes('unsaved'))).toBe(true)
    await packing.all()
    await expect
      .poll(() => states(p), { timeout: 15000 })
      .toEqual(all.map((_, i) => `${i + 1} of 4, saved`))
    const { started, most } = await packing.counts()
    expect(most).toBe(1)
    // One for each document.
    expect(started).toBe(4)
    const rows = await storedProjects(tool)
    expect(rows.map(({ id, file }) => [id, layerName(file)])).toEqual([
      ['A', 'First A'],
      ['B', 'Last B'],
      ['C', 'First C'],
      ['D', 'First D'],
    ])
  })

  test('of a hidden page takes every document, one at a time', async ({
    page: p,
    context,
  }) => {
    const tool = await openLarge(p, context, ['A', 'B', 'C'])
    const packing = await holdPacking(p)
    for (const name of ['A', 'B', 'C']) {
      await switchTo(p, name)
      await nameLayer(p, 'Hidden ' + name)
    }
    await setHidden(p, true)
    await packing.started(1)
    expect((await packing.counts()).most).toBe(1)
    await packing.all()
    await expect
      .poll(() => states(p), { timeout: 15000 })
      .toEqual(['1 of 3, saved', '2 of 3, saved', '3 of 3, saved'])
    expect(
      (await storedProjects(tool)).map(({ file }) => layerName(file)),
    ).toEqual(['Hidden A', 'Hidden B', 'Hidden C'])
    expect((await packing.counts()).most).toBe(1)
  })

  test('is given up with a document that is closed before its turn', async ({
    page: p,
    context,
  }) => {
    const tool = await openLarge(p, context, ['A', 'B'])
    const before = await storedProjects(tool)
    const packing = await holdPacking(p)
    await switchTo(p, 'A')
    await nameLayer(p, 'Changed A')
    await packing.started(1)
    await switchTo(p, 'B')
    await nameLayer(p, 'Changed B')
    await menu(p, 'Preferences')
    await p.getByLabel('Autosave locally').uncheck()
    await p.keyboard.press('Escape')
    await closeTab(p, 'B')
    await button(unsavedQuestion(p, 'B'), 'Discard changes').click()
    await expect(tab(p, 'B')).toHaveCount(0)
    await packing.all()
    await expect(status(p)).toHaveText('Saved locally', { timeout: 10000 })
    expect((await packing.counts()).started).toBe(1)
    const after = await storedProjects(tool)
    expect(layerName(after[0].file)).toBe('Changed A')
    expect(after[1]).toEqual(before[1])
  })

  test('without an answer concerns one document only', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    const tool = await openProjects(p, context, ['A', 'B'])
    const before = await storedProjects(tool)
    await switchTo(p, 'A')
    const release = await holdProjectChanges(tool, 'moved')
    await draw(p)
    await p.clock.runFor(1500)
    await expect(status(p)).toHaveText('Saving…')
    await p.clock.runFor(10500)
    await expect(status(p)).toHaveText('Storage is not responding')
    for (let i = 0; i < 3; i++) {
      await switchTo(p, 'B')
      await expect(status(p)).toHaveText('Saved locally')
      await switchTo(p, 'A')
      await expect(status(p)).toHaveText('Storage is not responding')
    }
    // Closed and opened again: the late answer belongs to the earlier document.
    await closeTab(p, 'A')
    await button(notSavedQuestion(p, 'A'), 'Close without waiting').click()
    await isActive(p, 'B')
    await goToLibrary(p)
    await openCard(p, 'A')
    await release()
    await isActive(p, 'A')
    await expect(status(p)).toHaveText('Saved locally')
    await expect(title(p, 'Undo')).toBeDisabled()
    // What was opened is what the late save stored.
    const after = await storedProjects(tool)
    expect(after[0].revision).not.toBe(before[0].revision)
    expect(after[1]).toEqual(before[1])
    await draw(p, 0.7)
    await p.clock.runFor(2000)
    await isSaved(p)
  })

  test('of every document waits for a locked database, and all finish after it', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    const all = ['A', 'B', 'C']
    const tool = await openProjects(p, context, all)
    const before = await storedProjects(tool)
    const release = await holdProjectChanges(tool, 'moved')
    for (const name of ['A', 'B']) {
      await switchTo(p, name)
      await draw(p)
      await p.clock.runFor(1500)
      await expect(status(p)).toHaveText('Saving…')
    }
    await p.clock.runFor(10500)
    const silent = 'storage is not responding'
    expect(await states(p)).toEqual([
      `1 of 3, ${silent}`,
      `2 of 3, ${silent}`,
      '3 of 3, saved',
    ])
    await release()
    await expect(strip(p).locator('.marker')).toHaveCount(0)
    const after = await storedProjects(tool)
    expect(after.map((row, i) => row.revision !== before[i].revision)).toEqual([
      true,
      true,
      false,
    ])
  })

  test('shows for each document what became of it', async ({
    page: p,
    context,
  }) => {
    const tool = await openProjects(p, context, ['A', 'B', 'C'])
    await switchTo(p, 'A')
    await changeElsewhere(tool, 'A')
    await draw(p)
    await expect(status(p)).toHaveText('Changed in another tab')
    await switchTo(p, 'B')
    const free = await fillStorage(p)
    await draw(p)
    await expect(status(p)).toHaveText('Save failed')
    const expected = {
      A: 'Changed in another tab',
      B: 'Save failed',
      C: 'Saved locally',
    }
    for (const name of ['C', 'A', 'B', 'C', 'B', 'A'] as const) {
      await switchTo(p, name)
      await expect(status(p)).toHaveText(expected[name])
    }
    // Leaving a document tries its failed save again.
    await expect
      .poll(() => states(p))
      .toEqual([
        '1 of 3, changed in another tab',
        '2 of 3, save failed',
        '3 of 3, saved',
      ])
    await free()
  })
})

test('a rename in the library takes its turn with the saves of the document', async ({
  page: p,
  context,
}) => {
  const tool = await openLarge(p, context, ['A'])
  const packing = await holdPacking(p)
  await nameLayer(p, 'Drawn')
  await packing.started(1)
  await goToLibrary(p)
  await manage(p, 'A')
  await p.getByLabel('Project name').fill('Renamed')
  await button(p, 'Rename').click()
  await packing.all()
  await expect(card(p, 'Renamed')).toBeVisible()
  await button(p, 'Studio').click()
  await isActive(p, 'Renamed')
  await isSaved(p)
  await expect(title(p, 'Undo')).toBeVisible()
  const [row] = await storedProjects(tool)
  expect([row.title, contentOf(row.file).title, layerName(row.file)]).toEqual([
    'Renamed',
    'Renamed',
    'Drawn',
  ])
  // The document knows the new version, so the next save is not refused.
  await nameLayer(p, 'Again')
  await expect(status(p)).not.toHaveText('Saved locally')
  await isSaved(p)
  expect(layerName((await storedProjects(tool))[0].file)).toBe('Again')
})

test('deleting an open project asks again when it was changed meanwhile', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B'], { autosave: false })
  await switchTo(p, 'A')
  await draw(p)
  await goToLibrary(p)
  await manage(p, 'A')
  await button(p, 'Delete').click()
  await expect(dialog(p, 'Project information')).toContainText('unsaved')
  await button(p, 'Delete project').click()
  await expect(card(p, 'A')).toHaveCount(0)
  await button(p, 'Studio').click()
  expect(await names(p)).toEqual(['B'])
  await isActive(p, 'B')
  expect((await storedProjects(tool)).map((r) => r.id)).toEqual(['B'])
})

test.describe('a deletion that is confirmed late', () => {
  // Leaves the library while storage has not answered yet.
  async function deleteLate(p: Page, tool: Page, name: string) {
    const release = await holdProjectChanges(tool, 'moved')
    await goToLibrary(p)
    await manage(p, name)
    await confirmDelete(p)
    await p.clock.runFor(10500)
    await expect(p.getByText(/does not know yet/)).toBeVisible()
    await p.keyboard.press('Escape')
    await button(p, 'Studio').click()
    await isActive(p, name)
    return release
  }

  test('leads to the library after the last document', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    const tool = await openProjects(p, context, ['A'])
    const release = await deleteLate(p, tool, 'A')
    await release()
    await expect(p.getByRole('heading', { name: 'Library' })).toBeVisible()
    await expect(card(p, 'A')).toHaveCount(0)
    await expect(button(p, 'Studio')).toHaveCount(0)
  })

  test('looks at the project that is shown instead', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    const tool = await openProjects(p, context, ['A', 'B'])
    // Without a message, so only looking at it can tell.
    await storeProject(
      tool,
      { id: 'A', title: 'A', revision: 'elsewhere' },
      projectFile('A', 'A'),
    )
    const release = await deleteLate(p, tool, 'B')
    await release()
    await isActive(p, 'A')
    await expect(status(p)).toHaveText('Changed in another tab')
  })

  test('saves no other document from the dialog about the deleted one', async ({
    page: p,
    context,
  }) => {
    await p.clock.install()
    const tool = await openProjects(p, context, ['A', 'B'], { autosave: false })
    await draw(p)
    await switchTo(p, 'A')
    const release = await deleteLate(p, tool, 'A')
    await title(p, 'Studio menu').click()
    await release()
    await expect(strip(p).locator('.tab-title')).toHaveText(['B'])
    await button(dialog(p, 'Studio menu'), 'Save locally').click()
    await expect(p.getByRole('dialog')).toHaveCount(0)
    expect(await states(p)).toEqual(['1 of 1, unsaved changes'])
    expect((await storedProjects(tool))[0].revision).toBe('first')
  })
})

test('a download that waits holds the moment it was chosen', async ({
  page: p,
  context,
}) => {
  await openLarge(p, context, ['A', 'B'])
  const packing = await holdPacking(p)
  await switchTo(p, 'A')
  await nameLayer(p, 'Saved')
  await packing.started(1)
  await switchTo(p, 'B')
  await nameLayer(p, 'At the choice')
  await title(p, 'Export artwork').click()
  const download = p.waitForEvent('download')
  await button(p, 'Download .inkproj').click()
  await p.keyboard.press('Escape')
  await nameLayer(p, 'Later')
  await packing.all()
  const file = contentOf(await bytesOf(await download))
  expect([file.title, file.layers[0].name]).toEqual(['B', 'At the choice'])
})

test('all documents work offline and without a server', async ({
  page: p,
  context,
}) => {
  await context.route('**/api/**', (route) => route.abort())
  const tool = await openProjects(p, context, ['A', 'B'])
  await context.setOffline(true)
  for (const name of ['A', 'B']) {
    await switchTo(p, name)
    await nameLayer(p, 'Offline ' + name)
  }
  await expect
    .poll(async () =>
      (await storedProjects(tool)).map(({ file }) => layerName(file)),
    )
    .toEqual(['Offline A', 'Offline B'])
  await closeTab(p, 'A')
  await goToLibrary(p)
  await openCard(p, 'A')
  await isActive(p, 'A')
  await newCanvas(p, 'C')
  await isSaved(p)
  await menu(p, 'Import project')
  await chooseFile(p, projectFile('x', 'Imported'))
  await isActive(p, 'Imported')
  await isSaved(p)
  expect(await names(p)).toEqual(['B', 'A', 'C', 'Imported'])
  await context.setOffline(false)
})
