import { expect, test } from '@playwright/test'

for (const width of [1280, 390]) {
  test(
    'themed dropdown interactions ' + width,
    async ({ page, browserName }) => {
      await page.setViewportSize({ width, height: 780 })
      await page.emulateMedia({ colorScheme: width === 390 ? 'light' : 'dark' })
      await page.goto('/')
      const box = (name: string) => page.getByRole('combobox', { name })
      const list = page.getByRole('listbox')
      const button = (name: string) =>
        page.getByRole('button', { name, exact: true })
      async function pick(name: string, choice: string) {
        await box(name).click()
        await expect(list).toBeInViewport({ ratio: 1 })
        await page.getByRole('option', { name: choice, exact: true }).click()
        await expect(box(name)).toHaveText(choice)
        await expect(list).toHaveCount(0)
      }
      await button('Library').click()
      await button('Samples').click()
      const sort = box('Sort projects')
      const bounds = await sort.boundingBox()
      await sort.click()
      await expect(list).toBeInViewport({ ratio: 1 })
      await expect(list.getByRole('option', { selected: true })).toHaveText(
        'Last modified — newest first',
      )
      if (browserName === 'chromium') {
        const file = 'drop-' + width + '.png'
        if (process.env.REVIEW)
          await page.screenshot({ path: 'review/' + file })
        else
          await expect(page).toHaveScreenshot(file, {
            maxDiffPixelRatio: 0.001,
          })
      }
      await sort.press('ArrowDown')
      await sort.press('Enter')
      await expect(sort).toHaveText('Oldest')
      await sort.press('n')
      await sort.press('a')
      await sort.press('Enter')
      await expect(sort).toHaveText('A to Z')
      expect(await sort.boundingBox()).toEqual(bounds)
      await expect(page.locator('.work strong').first()).toHaveText(
        'Almond Blossom',
      )
      await sort.click()
      await page.getByRole('heading', { name: 'Library' }).click()
      await expect(list).toHaveCount(0)
      await button('New canvas').click()
      await box('Resolution').click()
      await expect(list).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('Escape')
      await expect(list).toHaveCount(0)
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await page.getByText('Red Fuji').click()
      await expect(page.getByText('Saved locally')).toBeVisible()
      if (width === 390)
        await page.getByTitle('Layers', { exact: true }).click()
      await pick('Blend mode', 'Multiply')
      await page.getByTitle('Brushes panel').click()
      await pick('Brush category', 'Favorites')
      await page.getByTitle('Colors panel').click()
      await pick('Palette', 'Recent')
    },
  )
}
