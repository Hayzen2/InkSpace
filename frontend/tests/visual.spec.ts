import { test, expect } from '@playwright/test'
import {
  holdProjectChanges,
  storeProject,
  storedProjects,
} from './test-support/project-database'
import {
  button,
  dialog,
  draw,
  menu,
  openLibrary,
  startDrawing,
  status,
} from './test-support/studio-actions'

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
    const [{ id, title }] = await storedProjects(p)
    await storeProject(p, { id, title }, new Uint8Array([0]))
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
    await menu(p, 'Library')
    await expect(dialog(p, 'Changes not saved')).toBeVisible()
    await shot('leave-unsaved')

    // Without this, the browser would ask about the unsaved drawing.
    await button(p, 'Leave without saving').click()
    const tool = await context.newPage()
    await tool.goto('/ink.svg')
    await holdProjectChanges(tool)
    await openLibrary(p)
    await expect(p.getByText('is slow to open its storage')).toBeVisible({
      timeout: 8000,
    })
    await shot('slow-storage')
  })
