// The dialogs and notices about stored projects: keyboard, contrast and fit.
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import {
  archiveOf,
  pngUrl,
} from '../src/persistence/test-support/project-samples'
import { holdFileWork } from './test-support/library-probes'
import {
  createEarlierDatabase,
  saveAsEarlierVersion,
  storeProject,
} from './test-support/project-database'
import {
  button,
  card,
  chooseFile,
  dialog,
  draw,
  manage,
  menu,
  openLibrary,
  startDrawing,
  status,
  title,
} from './test-support/studio-actions'

const file = (changes: object = {}) =>
  archiveOf({
    version: 1,
    id: 'x',
    title: 'Study',
    width: 40,
    height: 30,
    layers: [
      {
        id: 'one',
        name: 'Layer 1',
        visible: true,
        opacity: 1,
        png: pngUrl(40, 30),
      },
    ],
    ...changes,
  })

const failSaves = (p: Page) =>
  p.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Full', 'QuotaExceededError')
    }
  })
async function changeElsewhere(p: Page) {
  const id = await p.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const open = indexedDB.open('inkspace-local')
        open.onsuccess = () => {
          const keys = open.result
            .transaction('entries')
            .objectStore('entries')
            .getAllKeys()
          keys.onsuccess = () => {
            open.result.close()
            resolve(String(keys.result[0]))
          }
        }
      }),
  )
  await storeProject(
    p,
    { id, title: 'A project with a rather long title for a small screen' },
    file({ id }),
  )
}

const states: Record<
  string,
  { box: string; reach(p: Page): Promise<unknown> }
> = {
  'the conflict': {
    box: 'Changed in another tab',
    async reach(p) {
      await startDrawing(p)
      await changeElsewhere(p)
      await draw(p)
      await expect(status(p)).toHaveText('Changed in another tab', {
        timeout: 10000,
      })
      await button(status(p), 'Changed in another tab').press('Enter')
    },
  },
  'leaving with a conflict': {
    box: 'Changed in another tab',
    async reach(p) {
      await startDrawing(p)
      await changeElsewhere(p)
      await draw(p)
      await title(p, 'Close Untitled illustration').click()
    },
  },
  'leaving after a failed save': {
    box: 'Changes to “Untitled illustration” are not saved',
    async reach(p) {
      await startDrawing(p)
      await failSaves(p)
      await draw(p)
      await title(p, 'Close Untitled illustration').click()
    },
  },
  'the export of a large project': {
    box: 'Project too large',
    async reach(p) {
      await startDrawing(p)
      await p.evaluate(() =>
        Object.defineProperty(Blob.prototype, 'size', {
          get: () => 65 * 1024 * 1024,
        }),
      )
      await title(p, 'Export artwork').click()
      await button(p, 'Download .inkproj').click()
    },
  },
  'the question of an import': {
    box: 'Import project',
    async reach(p) {
      await startDrawing(p)
      await menu(p, 'Import project')
      await chooseFile(p, file({ later: 1 }))
      await expect(button(p, 'Don’t open')).toBeFocused()
    },
  },
  'a failed import': {
    box: 'Import project',
    async reach(p) {
      await startDrawing(p)
      await menu(p, 'Import project')
      await chooseFile(p, file({ version: 2 }))
      await expect(p.getByRole('alert')).toBeVisible()
    },
  },
}

// These open in the library, so Escape goes back to the project there.
const inLibrary: typeof states = {
  'the information about a project': {
    box: 'Project information',
    reach: openInformation,
  },
  'a project action that waits': {
    box: 'Project information',
    async reach(p) {
      await openInformation(p)
      await holdFileWork(p)
      await p.getByLabel('Project name').fill('Renamed')
      await button(p, 'Rename').press('Enter')
      await expect(p.getByText('Preparing…')).toBeVisible()
    },
  },
  'a project action that failed': {
    box: 'Project information',
    async reach(p) {
      await openInformation(p)
      await failSaves(p)
      await p.getByLabel('Project name').fill('Renamed')
      await button(p, 'Rename').press('Enter')
      await expect(p.getByRole('alert')).toBeVisible()
    },
  },
  'a rename that was refused': {
    box: 'Project information',
    async reach(p) {
      await openInformation(p)
      await changeElsewhere(p)
      await p.getByLabel('Project name').fill('Renamed')
      await button(p, 'Rename').press('Enter')
      await expect(p.getByText('It was not renamed')).toBeVisible()
    },
  },
  'the question before deleting': {
    box: 'Project information',
    async reach(p) {
      await openInformation(p)
      await button(p, 'Delete').press('Enter')
      await expect(button(p, 'Keep project')).toBeFocused()
    },
  },
  'the question about a newer version': {
    box: 'Project information',
    async reach(p) {
      await openInformation(p)
      await changeElsewhere(p)
      await button(p, 'Delete').press('Enter')
      await button(p, 'Delete project').press('Enter')
      await expect(p.getByText('Delete this newer version?')).toBeVisible()
    },
  },
}
async function openInformation(p: Page) {
  await startDrawing(p)
  await menu(p, 'Library')
  await manage(p, 'Untitled illustration')
}

for (const theme of ['light', 'dark'] as const)
  for (const width of [360, 1440])
    for (const [name, { box, reach }] of Object.entries({
      ...states,
      ...inLibrary,
    }))
      test(`${name} is readable, fits and closes by keyboard (${theme}, ${width} px)`, async ({
        page: p,
        browserName,
      }) => {
        await p.emulateMedia({ colorScheme: theme })
        await p.setViewportSize({ width, height: 740 })
        await reach(p)
        const shown = dialog(p, box)
        await expect(shown).toBeVisible()
        const size = (await shown.boundingBox())!
        expect(size.x).toBeGreaterThanOrEqual(0)
        expect(size.x + size.width).toBeLessThanOrEqual(width)
        expect(size.y + size.height).toBeLessThanOrEqual(740)
        expect(
          await shown.evaluate((e) => e.scrollWidth - e.clientWidth),
        ).toBeLessThanOrEqual(0)
        if (browserName === 'chromium') {
          const { violations } = await new AxeBuilder({ page: p })
            .include('dialog')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
          expect(
            violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
          ).toEqual([])
        }
        // Every choice can be reached, and Escape goes back to the document.
        await expect(shown.locator(':focus')).toHaveCount(1)
        await p.keyboard.press('Escape')
        await expect(p.getByRole('dialog')).toHaveCount(0)
        await expect(
          name in states
            ? p.locator('.viewport canvas')
            : p.getByRole('heading', { name: 'Library' }),
        ).toBeVisible()
      })

test('the notice about an older tab moves nothing', async ({
  page: p,
  context,
  browserName,
}) => {
  await p.setViewportSize({ width: 390, height: 740 })
  const tool = await context.newPage()
  await tool.goto('/ink.svg')
  const row = { id: 'a', title: 'Study', updatedAt: 1, file: [...file()] }
  await createEarlierDatabase(tool, [row])
  await openLibrary(p)
  await expect(card(p, 'Study')).toBeVisible()
  const place = () => card(p, 'Study').boundingBox()
  const before = await place()
  await saveAsEarlierVersion(tool, row)
  await p.getByRole('button', { name: 'Home', exact: true }).click()
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await expect(button(p, 'Recover as copies')).toBeVisible()
  expect(await place()).toEqual(before)
  const notice = (await p.locator('.toast').boundingBox())!
  expect(notice.x).toBeGreaterThanOrEqual(0)
  expect(notice.x + notice.width).toBeLessThanOrEqual(390)
  if (browserName === 'chromium')
    for (const colorScheme of ['light', 'dark'] as const) {
      await p.emulateMedia({ colorScheme })
      const { violations } = await new AxeBuilder({ page: p })
        .include('.toasts')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
      expect(violations.map((v) => v.id)).toEqual([])
    }
})
