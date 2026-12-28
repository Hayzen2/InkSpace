import { test, expect } from '@playwright/test'
import { pngUrl } from '../src/persistence/test-support/project-samples'
import { row, seed } from './test-support/library-projects'
import {
  changeElsewhere,
  closeTab,
  notSavedQuestion,
  openProjects,
  strip,
  switchTo,
} from './test-support/open-documents'
import {
  holdProjectChanges,
  storeProject,
  storedProjects,
} from './test-support/project-database'
import {
  button,
  card,
  dialog,
  draw,
  manage,
  openLibrary,
  startDrawing,
  status,
  title,
} from './test-support/studio-actions'

const UNTITLED = 'Untitled illustration'

for (const [width, height] of [
  [1920, 1080],
  [1440, 900],
  [1280, 720],
  [1024, 768],
  [768, 1024],
  [430, 932],
  [390, 844],
  [360, 800],
]) {
  test('layout ' + width, async ({ page }) => {
    const dark = [1920, 1280, 768, 390].includes(width)
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
    await page.goto('/')
    const click = async (title: string) =>
      page.getByTitle(title, { exact: true }).click()
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true }).click()
    async function shot(label: string) {
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(Array.from(document.images).map((i) => i.decode()))
      })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
      const file = width + '-' + label + '.png'
      if (process.env.REVIEW) await page.screenshot({ path: 'review/' + file })
      else
        await expect(page).toHaveScreenshot(file, {
          animations: 'disabled',
          maxDiffPixelRatio: 0.001,
        })
    }
    await expect(page.getByText('Red Fuji')).toBeVisible()
    await shot('welcome')
    if ([1440, 390].includes(width)) {
      await button('Library')
      await expect(page.getByText('Your first canvas awaits')).toBeVisible()
      await shot('empty')
      await button('Samples')
      await shot('library')
      await button('Sign in')
      await shot('login')
      await page.keyboard.press('Escape')
      await button('New canvas')
      await shot('new')
      await page.keyboard.press('Escape')
      await click('Preferences')
      await shot('preferences')
      await button('Tablet diagnostics')
      await shot('tablet')
      await page.keyboard.press('Escape')
    }
    await page.getByText('Red Fuji').click()
    await expect(page.getByText('Saved locally')).toBeVisible()
    await shot('workspace')
    if ([1440, 390].includes(width)) {
      await click('Brushes')
      await shot('brushes')
      await click('Colors panel')
      await shot('colors')
      await click('Layers panel')
      await shot('layers')
      await click('Close inspector')
      await click('Export artwork')
      await shot('export')
      await page.keyboard.press('Escape')
      await click('Studio menu')
      await shot('menu')
    }
  })
}

for (const [width, height, colorScheme] of [
  [1440, 900, 'light'],
  [390, 844, 'dark'],
] as const)
  test('stored project states ' + width, async ({ page: p, context }) => {
    await p.setViewportSize({ width, height })
    await p.emulateMedia({ colorScheme })
    const shot = (label: string) =>
      expect(p).toHaveScreenshot(`${width}-${label}.png`, {
        animations: 'disabled',
        maxDiffPixelRatio: 0.001,
        // Its text holds a local date.
        mask: [p.getByText('Another tab saved')],
      })
    await startDrawing(p)
    const [stored] = await storedProjects(p)
    await storeProject(
      p,
      { id: stored.id, title: stored.title },
      new Uint8Array([0]),
    )
    await draw(p)
    await expect(status(p)).toHaveText('Changed in another tab')
    await button(status(p), 'Changed in another tab').click()
    await expect(dialog(p, 'Changed in another tab')).toBeVisible()
    await shot('save-conflict')

    await startDrawing(p)
    await p.evaluate(() => {
      IDBObjectStore.prototype.put = () => {
        throw new DOMException('Full', 'QuotaExceededError')
      }
    })
    await draw(p)
    await expect(status(p)).toHaveText('Save failed')
    await closeTab(p, UNTITLED)
    await expect(notSavedQuestion(p, UNTITLED)).toBeVisible()
    await shot('leave-unsaved')

    // Without this, the browser would ask about the unsaved drawing.
    await button(p, 'Discard changes').click()
    const tool = await context.newPage()
    await tool.goto('/ink.svg')
    await holdProjectChanges(tool)
    await openLibrary(p)
    await expect(p.getByText('is slow to open its storage')).toBeVisible({
      timeout: 8000,
    })
    await shot('slow-storage')
  })

for (const [width, height, colorScheme] of [
  [1440, 900, 'dark'],
  [390, 844, 'light'],
] as const)
  test('several documents ' + width, async ({ page: p, context }) => {
    await p.setViewportSize({ width, height })
    await p.emulateMedia({ colorScheme })
    const shot = (label: string) =>
      expect(p).toHaveScreenshot(`${width}-${label}.png`, {
        animations: 'disabled',
        maxDiffPixelRatio: 0.001,
      })
    const all = ['Harbour', 'A long title for a small drawing', 'Study']
    const tool = await openProjects(p, context, all, { autosave: false })
    await changeElsewhere(tool, 'Harbour')
    await expect(strip(p).locator('.attention')).toHaveCount(1)
    await switchTo(p, all[1])
    await draw(p)
    await expect(status(p)).toHaveText('Unsaved')
    await p.evaluate(() => document.fonts.ready.then(() => {}))
    await shot('documents')
    await title(p, 'Studio menu').click()
    await shot('documents-menu')
    await p.keyboard.press('Escape')
    await closeTab(p, all[1])
    // Long names are shortened in the question.
    await expect(
      p.getByRole('dialog', { name: /^Save changes to “A long title/ }),
    ).toBeVisible()
    await shot('close-unsaved')
  })

test.describe('stored projects', () => {
  // The dialog shows a time, which depends on the time zone.
  test.use({ timezoneId: 'UTC' })
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ])
    test(
      'library and project dialog ' + width,
      async ({ page: p, context }) => {
        const shapes = {
          Landscape: { width: 1500, height: 1001, preview: '/1.jpg' },
          Portrait: { width: 60, height: 90, preview: pngUrl(60, 90) },
          Panorama: { width: 90, height: 20, preview: pngUrl(90, 20) },
          'A sketch without a picture, and with a long name that does not fit':
            {
              preview: undefined,
            },
        }
        await seed(
          context,
          Object.entries(shapes).map(([title, shape], i) =>
            row(title, { ...shape, updatedAt: Date.UTC(2026, 0, 9 - i, 12) }),
          ),
        )
        await p.setViewportSize({ width, height })
        await p.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' })
        await openLibrary(p)
        await expect(card(p, 'Panorama')).toBeVisible()
        const shot = async (label: string) => {
          await p.evaluate(async () => {
            await document.fonts.ready
            await Promise.all(
              Array.from(document.images).map((i) => i.decode()),
            )
          })
          await expect(p).toHaveScreenshot(`${width}-${label}.png`, {
            animations: 'disabled',
            maxDiffPixelRatio: 0.001,
          })
        }
        await shot('library-projects')
        await manage(p, 'Landscape')
        await shot('project-information')
        await button(p, 'Delete').click()
        await shot('project-delete')
      },
    )
})
