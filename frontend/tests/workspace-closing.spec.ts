// Closing documents and leaving the page: what is asked, what is stored, what is shown.
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { holdNextRead } from './test-support/library-probes'
import { fullRow, projectFile, seed } from './test-support/library-projects'
import {
  changeElsewhere,
  closeTab,
  fillStorage,
  goToLibrary,
  holdLayerImages,
  isActive,
  names,
  newCanvas,
  notSavedQuestion,
  openCard,
  openProjects,
  states,
  strip,
  switchTo,
  tab,
  unsavedQuestion,
  viewOf,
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
  canvas,
  card,
  contentOf,
  dialog,
  downloadFrom,
  draw,
  isSaved,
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
const focused = (p: Page) =>
  p.evaluate(() => document.activeElement?.getAttribute('title'))
// Whether the browser would warn before the page is left.
const warns = (p: Page) =>
  p.evaluate(() => {
    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)
    return leaving.defaultPrevented
  })
test('stored documents close at once, and the neighbour is shown', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B', 'C', 'D'])
  const before = await storedProjects(tool)
  await switchTo(p, 'B')
  await closeTab(p, 'B')
  await isActive(p, 'C')
  await expect.poll(() => focused(p)).toBe('C')
  await switchTo(p, 'D')
  await closeTab(p, 'D')
  await isActive(p, 'C')
  // An inactive one changes nothing that is shown.
  const shown = await picture(p)
  await closeTab(p, 'A')
  await isActive(p, 'C')
  expect(await names(p)).toEqual(['C'])
  await showsPicture(p, shown)
  await closeTab(p, 'C')
  await expect(p.getByRole('heading', { name: 'Library' })).toBeVisible()
  await expect(button(p, 'New canvas')).toBeFocused()
  await expect(button(p, 'Studio')).toHaveCount(0)
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(await storedProjects(tool)).toEqual(before)
  // Opened again, it is complete and has no undo steps.
  await openCard(p, 'C')
  await isActive(p, 'C')
  await showsPicture(p, shown)
  await expect(title(p, 'Undo')).toBeDisabled()
})

test('with autosave, a document closes after its last stroke is stored', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B'])
  await draw(p)
  await closeTab(p, 'B')
  await isActive(p, 'A')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(await names(p)).toEqual(['A'])
  expect(
    contentOf((await storedProjects(tool))[1].file).layers[0].png,
  ).not.toBe('')
})

test('without autosave, all three choices do what they say', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B', 'C'], {
    autosave: false,
  })
  const before = await storedProjects(tool)
  for (const name of ['A', 'B', 'C']) {
    await switchTo(p, name)
    await draw(p)
  }
  const drawn = await picture(p)
  const view = await viewOf(p)

  // The active one.
  await closeTab(p, 'C')
  await expect(unsavedQuestion(p, 'C')).toBeVisible()
  await expect(button(unsavedQuestion(p, 'C'), 'Save and close')).toBeFocused()
  await button(unsavedQuestion(p, 'C'), 'Keep drawing').click()
  await isActive(p, 'C')
  // Back where the closing was started.
  await expect.poll(() => focused(p)).toBe('Close C')
  expect(await names(p)).toEqual(['A', 'B', 'C'])
  await showsPicture(p, drawn)
  expect(await viewOf(p)).toEqual(view)
  await expect(title(p, 'Undo')).toBeEnabled()
  expect(await storedProjects(tool)).toEqual(before)

  // Inactive ones: the question names them, and the shown document stays.
  await closeTab(p, 'A')
  await expect(unsavedQuestion(p, 'A')).toBeVisible()
  await button(unsavedQuestion(p, 'A'), 'Discard changes').click()
  await expect(tab(p, 'A')).toHaveCount(0)
  expect(await storedProjects(tool)).toEqual(before)
  await closeTab(p, 'B')
  await button(unsavedQuestion(p, 'B'), 'Save and close').click()
  await expect(tab(p, 'B')).toHaveCount(0)
  await isActive(p, 'C')
  await showsPicture(p, drawn)
  const after = await storedProjects(tool)
  expect([after[0], after[2]]).toEqual([before[0], before[2]])
  expect(after[1].revision).not.toBe(before[1].revision)
})

test('a failed save can be tried again, downloaded or given up', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B'])
  const before = await storedProjects(tool)
  const free = await fillStorage(p)
  await draw(p)
  await expect(status(p)).toHaveText('Save failed')
  await switchTo(p, 'A')
  await closeTab(p, 'B')
  const box = notSavedQuestion(p, 'B')
  await expect(box.getByRole('alert')).toContainText('storage full')
  await expect(button(box, 'Keep drawing')).toBeFocused()
  const file = await downloadFrom(p, () =>
    button(box, 'Download project').click(),
  )
  expect(file.suggestedFilename()).toBe('B.inkproj')
  await button(box, 'Try again').click()
  await expect(box.getByRole('alert')).toContainText('storage full')
  await free()
  await button(box, 'Try again').click()
  await expect(tab(p, 'B')).toHaveCount(0)
  expect((await storedProjects(tool))[1].revision).not.toBe(before[1].revision)

  await fillStorage(p)
  await draw(p)
  await expect(status(p)).toHaveText('Save failed')
  await closeTab(p, 'A')
  await button(notSavedQuestion(p, 'A'), 'Discard changes').click()
  await expect(p.getByRole('heading', { name: 'Library' })).toBeVisible()
  expect((await storedProjects(tool))[0]).toEqual(before[0])
})

test('closing without waiting stores the started save once', async ({
  page: p,
  context,
}) => {
  await p.clock.install()
  const tool = await openProjects(p, context, ['A', 'B'])
  const before = await storedProjects(tool)
  const release = await holdProjectChanges(tool, 'moved')
  await draw(p)
  await p.clock.runFor(1500)
  await expect(status(p)).toHaveText('Saving…')
  await p.clock.runFor(10500)
  await expect(status(p)).toHaveText('Storage is not responding')
  await closeTab(p, 'B')
  const box = notSavedQuestion(p, 'B')
  await expect(box).toContainText('The save may still succeed.')
  await expect(button(box, 'Try again')).toHaveCount(0)
  await button(box, 'Close without waiting').click()
  await expect(tab(p, 'B')).toHaveCount(0)
  await expect(p.getByText(/was saved|cancelled/)).toHaveCount(0)
  expect(await warns(p)).toBe(true)
  await release()
  await expect
    .poll(async () => (await storedProjects(tool))[1].revision)
    .not.toBe(before[1].revision)
  const [, late] = await storedProjects(tool)
  await p.clock.runFor(15000)
  expect((await storedProjects(tool))[1]).toEqual(late)
  expect(await warns(p)).toBe(false)
})

test('a changed project is never overwritten by closing', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B', 'C'])
  await switchTo(p, 'A')
  for (const id of ['A', 'B']) await changeElsewhere(tool, id)
  await draw(p)
  await expect(status(p)).toHaveText('Changed in another tab')
  const before = await storedProjects(tool)
  // Without changes of its own, but still an earlier version with undo steps.
  await switchTo(p, 'B')
  await expect(status(p)).toHaveText('Changed in another tab')
  await switchTo(p, 'C')
  await closeTab(p, 'B')
  await expect(conflict(p)).toContainText('saved a newer version of “B”')
  await button(conflict(p), 'Close document').click()
  await expect(tab(p, 'B')).toHaveCount(0)
  await closeTab(p, 'A')
  await expect(conflict(p)).toContainText('Your changes here are not saved')
  await button(conflict(p), 'Keep drawing').click()
  expect(await names(p)).toEqual(['A', 'C'])
  await closeTab(p, 'A')
  await button(conflict(p), 'Save as a copy').click()
  await expect(tab(p, 'A')).toHaveCount(0)
  const after = await storedProjects(tool)
  expect(after.filter(({ id }) => 'ABC'.includes(id))).toEqual(before)
  const copy = after.find(({ title }) => title === 'A copy')!
  expect(contentOf(copy.file).background).toBe('#cc2222')
})

test('a question is asked again when its reason changes', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A'], { autosave: false })
  await draw(p)
  await closeTab(p, 'A')
  await expect(unsavedQuestion(p, 'A')).toBeVisible()
  await changeElsewhere(tool, 'A')
  await expect(conflict(p)).toBeVisible()
  await expect(unsavedQuestion(p, 'A')).toHaveCount(0)
  await button(conflict(p), 'Discard changes').click()
  await expect(p.getByRole('heading', { name: 'Library' })).toBeVisible()
  expect((await storedProjects(tool))[0].revision).toBe('elsewhere')
})

test('a question keeps its document while another one is still closing', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B', 'C'])
  await changeElsewhere(tool, 'B')
  await expect.poll(() => states(p)).toContain('2 of 3, changed in another tab')
  await switchTo(p, 'A')
  await isSaved(p)
  // Without a message, so only the save of A finds out.
  await storeProject(
    tool,
    { id: 'A', title: 'A', revision: 'elsewhere' },
    projectFile('A', 'A'),
  )
  const release = await holdProjectChanges(tool, 'moved')
  await draw(p)
  await closeTab(p, 'A')
  await expect(p.getByText('Saving your changes…')).toBeVisible()
  await closeTab(p, 'B')
  await expect(conflict(p)).toContainText('saved a newer version of “B”')
  await release()
  await expect.poll(() => states(p)).toContain('1 of 3, changed in another tab')
  await expect(conflict(p)).toContainText('“B”')
  await expect(button(conflict(p), 'Discard changes')).toHaveCount(0)
  await button(conflict(p), 'Close document').click()
  await expect(conflict(p)).toContainText('Another tab saved “A”')
  expect(await names(p)).toEqual(['A', 'C'])
  await button(conflict(p), 'Discard changes').click()
  await expect.poll(() => names(p)).toEqual(['C'])
})

test('keeping a document asks about the next one, and both keep their strokes', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B'])
  const stored = await storedProjects(tool)
  await draw(p)
  const strokesOfB = await picture(p)
  await isSaved(p)
  await changeElsewhere(tool, 'B')
  await switchTo(p, 'A')
  // Without a message, so only the save of A finds out.
  await storeProject(
    tool,
    { id: 'A', title: 'A', revision: 'elsewhere' },
    projectFile('A', 'A'),
  )
  const release = await holdProjectChanges(tool, 'moved')
  await draw(p, 0.6)
  const strokesOfA = await picture(p)
  await closeTab(p, 'A')
  await expect(p.getByText('Saving your changes…')).toBeVisible()
  await closeTab(p, 'B')
  await expect(conflict(p)).toContainText('“B”')
  await release()
  await expect.poll(() => states(p)).toContain('1 of 2, changed in another tab')
  await button(conflict(p), 'Keep drawing').click()
  await expect(conflict(p)).toContainText('Another tab saved “A”')
  await button(conflict(p), 'Keep drawing').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  expect(await names(p)).toEqual(['A', 'B'])
  await switchTo(p, 'A')
  await showsPicture(p, strokesOfA)
  await switchTo(p, 'B')
  // Leaves the question that switching to a changed project can ask.
  await showsPicture(p, strokesOfB)
  // Neither answer stored or deleted anything.
  const after = await storedProjects(tool)
  expect(after.map(({ revision }) => revision)).toEqual([
    'elsewhere',
    'elsewhere',
  ])
  expect(after).toHaveLength(stored.length)
})

test('closing beside an opening that is held', async ({ page: p, context }) => {
  const slow = projectFile('Slow', 'Slow')
  const tool = await openProjects(p, context, ['A', 'B'])
  await storeProject(tool, { id: 'Slow', title: 'Slow' }, slow)
  await openLibrary(p)
  for (const name of ['A', 'B']) {
    await openCard(p, name)
    await isActive(p, name)
    await goToLibrary(p)
  }
  const image = await holdLayerImages(
    p,
    contentOf(slow).layers[0].png.slice(-20),
  )
  await openCard(p, 'Slow')
  await image.asked()
  // The dialogs and tabs belong to the studio, which the library hides, so the tab
  // is closed from script.
  const close = (name: string) =>
    title(p, 'Close ' + name).evaluate((b: HTMLElement) => b.click())
  await close('A')
  await expect(tab(p, 'A')).toHaveCount(0)
  await image.release()
  await isActive(p, 'Slow')
  await expect.poll(() => names(p)).toEqual(['B', 'Slow'])

  // Closing the active one replaces the opening.
  await closeTab(p, 'Slow')
  await isActive(p, 'B')
  await goToLibrary(p)
  const again = await holdLayerImages(
    p,
    contentOf(slow).layers[0].png.slice(-20),
  )
  await openCard(p, 'Slow')
  await again.asked()
  await close('B')
  await expect(strip(p).locator('.tab-title')).toHaveCount(0)
  await again.release()
  await p.waitForTimeout(200)
  await expect(p.getByRole('heading', { name: 'Library' })).toBeVisible()
  await expect(strip(p).locator('.tab-title')).toHaveCount(0)
})

test('closing goes on after an opening without an answer was left', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B'])
  await changeElsewhere(tool, 'Silent')
  await goToLibrary(p)
  await expect(card(p, 'Silent')).toBeVisible()
  await button(p, 'Studio').click()
  const release = await holdProjectChanges(tool, 'moved')
  await draw(p)
  await closeTab(p, 'B')
  await expect(p.getByText('Saving your changes…')).toBeVisible()
  await goToLibrary(p)
  // Never released: storage stays silent.
  const read = await holdNextRead(p, 'files')
  await openCard(p, 'Silent')
  await release()
  await read.asked()
  await expect
    .poll(async () => (await storedProjects(tool))[1].revision)
    .not.toBe('first')
  await button(p, 'Studio').click()
  await expect(tab(p, 'B')).toHaveCount(0)
  await isActive(p, 'A')
})

test('a closing that ends later leaves the page the user went to', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A'])
  const release = await holdProjectChanges(tool, 'moved')
  await draw(p)
  await closeTab(p, 'A')
  await expect(p.getByText('Saving your changes…')).toBeVisible()
  await menu(p, 'Home')
  const preferences = title(p, 'Preferences')
  await preferences.focus()
  await release()
  await expect(button(p, 'Studio')).toHaveCount(0)
  await expect(button(p, 'Start drawing')).toBeVisible()
  await expect(preferences).toBeFocused()
})

test('the neighbour of a closed document is compared with storage', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B'])
  // Without a message, so only looking at it can tell.
  await storeProject(
    tool,
    { id: 'A', title: 'A', revision: 'elsewhere' },
    projectFile('A', 'A'),
  )
  await closeTab(p, 'B')
  await isActive(p, 'A')
  await expect(status(p)).toHaveText('Changed in another tab')
})

test('the last tab leads to the library, also after a question', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A'], { autosave: false })
  await draw(p)
  await tab(p, 'A').press('Delete')
  await button(unsavedQuestion(p, 'A'), 'Discard changes').click()
  await expect(button(p, 'New canvas')).toBeFocused()
  await expect(card(p, 'A')).not.toContainText('Open')
  await expect(strip(p)).toBeHidden()
})

test('a double click or a held key closes one tab only', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A', 'B', 'C', 'D'])
  // The next tab moves under the pointer at once.
  await tab(p, 'A').locator('..').locator('.tab-close').dblclick()
  await expect(tab(p, 'A')).toHaveCount(0)
  expect(await names(p)).toEqual(['B', 'C', 'D'])
  // The next tab gets the focus. Pressing a key that is down repeats it.
  await tab(p, 'D').focus()
  await p.keyboard.down('Delete')
  await isActive(p, 'C')
  await p.keyboard.down('Delete')
  await p.keyboard.up('Delete')
  expect(await names(p)).toEqual(['B', 'C'])
  await tab(p, 'C').press('Delete')
  await isActive(p, 'B')
  expect(await names(p)).toEqual(['B'])
})

test('a double click gives up the changes of one document only', async ({
  page: p,
  context,
}) => {
  const tool = await seed(context, [fullRow('Stored')])
  await context.addInitScript(() => localStorage.setItem('autosave', 'false'))
  // The list of projects gets no answer, so the page offers to reload.
  await holdProjectChanges(tool)
  await p.goto('/')
  await button(p, 'Start drawing').click()
  for (const name of ['A', 'B']) {
    await newCanvas(p, name)
    await draw(p)
  }
  const untitled = unsavedQuestion(p, 'Untitled illustration')
  await closeTab(p, 'Untitled illustration')
  await button(untitled, 'Discard changes').click()
  await goToLibrary(p)
  await button(p, 'Reload').click({ timeout: 15000 })
  await button(unsavedQuestion(p, 'A'), 'Discard changes').dblclick()
  await expect(unsavedQuestion(p, 'B')).toBeVisible()
  await button(unsavedQuestion(p, 'B'), 'Keep drawing').click()
  await button(p, 'Studio').click()
  await isActive(p, 'B')
  expect(await names(p)).toEqual(['A', 'B'])
})

test('reloading asks about each document and loses nothing when it is stopped', async ({
  page: p,
  context,
}) => {
  const tool = await seed(context, [fullRow('Stored')])
  await context.addInitScript(() => localStorage.setItem('autosave', 'false'))
  // The list of projects gets no answer, so the page offers to reload.
  const release = await holdProjectChanges(tool)
  await p.goto('/')
  await button(p, 'Start drawing').click()
  const drawn: Record<string, string> = {}
  for (const name of ['A', 'B', 'C']) {
    await newCanvas(p, name)
    await draw(p)
    drawn[name] = await picture(p)
  }
  await closeTab(p, 'Untitled illustration')
  await button(
    unsavedQuestion(p, 'Untitled illustration'),
    'Discard changes',
  ).click()
  await p.evaluate(() => Object.assign(window, { sameVisit: true }))
  await goToLibrary(p)
  await button(p, 'Reload').click({ timeout: 15000 })
  await expect(unsavedQuestion(p, 'A')).toBeVisible()
  await button(unsavedQuestion(p, 'A'), 'Discard changes').click()
  await expect(unsavedQuestion(p, 'B')).toBeVisible()
  await release()
  await button(unsavedQuestion(p, 'B'), 'Save and reload').click()
  await expect(unsavedQuestion(p, 'C')).toBeVisible()
  await expect(unsavedQuestion(p, 'C')).toContainText(
    'Documents saved before stay saved',
  )
  await button(unsavedQuestion(p, 'C'), 'Keep drawing').click()
  expect(await p.evaluate(() => 'sameVisit' in window)).toBe(true)
  await button(p, 'Studio').click()
  for (const name of ['A', 'B', 'C']) {
    await switchTo(p, name)
    await showsPicture(p, drawn[name])
    await expect(title(p, 'Undo')).toBeEnabled()
  }
  expect(await states(p)).toEqual([
    '1 of 3, unsaved changes',
    '2 of 3, saved',
    '3 of 3, unsaved changes',
  ])
  const rows = await storedProjects(tool)
  expect(rows.map((row) => row.title).sort()).toEqual(['B', 'Stored'])
})

test('a reload that was cancelled does not happen later', async ({
  page: p,
  context,
}) => {
  const tool = await seed(context, [fullRow('Stored')])
  await context.addInitScript(() => localStorage.setItem('autosave', 'false'))
  // The list of projects gets no answer, so the page offers to reload.
  const release = await holdProjectChanges(tool)
  await p.goto('/')
  await button(p, 'Start drawing').click()
  await draw(p)
  await p.evaluate(() => Object.assign(window, { sameVisit: true }))
  await goToLibrary(p)
  await button(p, 'Reload').click({ timeout: 15000 })
  const question = unsavedQuestion(p, 'Untitled illustration')
  await button(question, 'Save and reload').click()
  // The save waits for storage.
  await button(p, 'Cancel').click()
  await release()
  await button(p, 'Studio').click()
  await isSaved(p)
  await expect(title(p, 'Undo')).toBeEnabled()
  expect(await p.evaluate(() => 'sameVisit' in window)).toBe(true)
})

test('the browser warns only while something could be lost', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B'], { autosave: false })
  expect(await warns(p)).toBe(false)
  await draw(p)
  await switchTo(p, 'A')
  expect(await warns(p)).toBe(true)
  await goToLibrary(p)
  expect(await warns(p)).toBe(true)
  await button(p, 'Studio').click()
  await closeTab(p, 'B')
  await button(unsavedQuestion(p, 'B'), 'Discard changes').click()
  expect(await warns(p)).toBe(false)
  await changeElsewhere(tool, 'A')
  await expect(status(p)).toHaveText('Changed in another tab')
  expect(await warns(p)).toBe(true)
})

for (const colorScheme of ['light', 'dark'] as const)
  for (const width of [360, 1440])
    test(`tabs, their list and the question are accessible (${colorScheme}, ${width} px)`, async ({
      page: p,
      context,
      browserName,
    }) => {
      await p.emulateMedia({ colorScheme })
      await p.setViewportSize({ width, height: 740 })
      await openProjects(p, context, ['A', 'B', 'C'], { autosave: false })
      await draw(p)
      const check = async (part: string) => {
        if (browserName !== 'chromium') return
        const { violations } = await new AxeBuilder({ page: p })
          .include(part)
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
        expect(
          violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        ).toEqual([])
      }
      await check('.appbar')
      await title(p, 'Studio menu').click()
      await check('dialog')
      await p.keyboard.press('Escape')
      await closeTab(p, 'C')
      await expect(unsavedQuestion(p, 'C')).toBeVisible()
      await check('dialog')
      await p.keyboard.press('Escape')
      await expect(canvas(p)).toBeVisible()
    })

test('tabs, their list and the question fit at every width', async ({
  page: p,
  context,
}) => {
  const long = 'A long name for a small drawing of a lighthouse'
  await openProjects(p, context, ['A', 'B', long], { autosave: false })
  await draw(p)
  // Nothing sticks out, nothing is cut off, and controls are large enough to touch.
  const fits = (part: string, touch: boolean) =>
    p.evaluate(
      ([part, touch]) => {
        const area = document.querySelector(part as string)!
        const { left, right, top, bottom } = area.getBoundingClientRect()
        const small = [...area.querySelectorAll('button')].filter((control) => {
          const { width, height } = control.getBoundingClientRect()
          return touch && width > 0 && (height < 44 || width < 44)
        })
        return {
          inside:
            left >= 0 &&
            top >= 0 &&
            right <= innerWidth &&
            bottom <= innerHeight,
          noSideways:
            area.scrollWidth <= area.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth,
          small: small.map((control) => control.outerHTML.slice(0, 120)),
        }
      },
      [part, touch] as const,
    )
  const good = { inside: true, noSideways: true, small: [] }
  for (const colorScheme of ['light', 'dark'] as const)
    for (const width of [360, 390, 768, 1024, 1440]) {
      await p.emulateMedia({ colorScheme })
      await p.setViewportSize({ width, height: 844 })
      const touch = width < 720
      expect(await fits('.appbar', touch)).toEqual(good)
      await title(p, 'Studio menu').click()
      await expect(dialog(p, 'Studio menu')).toBeVisible()
      expect(await fits('dialog[open]', touch)).toEqual(good)
      await p.keyboard.press('Escape')
      await title(p, 'Close ' + long).click()
      await expect(
        p.getByRole('dialog', { name: /^Save changes/ }),
      ).toBeVisible()
      expect(await fits('dialog[open]', touch)).toEqual(good)
      await p.keyboard.press('Escape')
      await expect(p.getByRole('dialog')).toHaveCount(0)
    }
})
