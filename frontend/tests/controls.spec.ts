import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true })
const fill = (control: Locator) =>
  control.evaluate((el) => getComputedStyle(el).backgroundColor)

for (const width of [1280, 360]) {
  test(
    'studio commands and document close targets ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
      await page.goto('/')
      await page.getByText('Red Fuji').click()
      const menu = page.getByTitle('Studio menu')
      await menu.click()
      const dialog = page.getByRole('dialog')
      await expect(dialog.getByRole('navigation')).toHaveCount(3)
      await expect(dialog.locator('nav button')).toHaveCount(12)
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true)
      await checkSurfaces(page)
      await dialog.getByRole('button', { name: 'New canvas' }).click()
      await button(page, 'Create canvas').click()
      const strip = page.getByRole('navigation', { name: 'Open documents' })
      const close = strip.getByRole('button', {
        name: 'Close Untitled illustration',
      })
      await expect(close).toBeInViewport({ ratio: 1 })
      await expect(strip.locator('.current button').first()).toBeInViewport({
        ratio: 1,
      })
      if (process.env.REVIEW)
        await page
          .locator('.appbar')
          .screenshot({ path: 'review/' + width + '-tabs.png' })
      await close.focus()
      await page.keyboard.press('Enter')
      await expect(strip.locator('.current')).toHaveText('Red Fuji')
      await expect(strip.getByTitle('Close Red Fuji')).toBeInViewport({
        ratio: 1,
      })
    },
  )
}

async function checkSurfaces(page: Page) {
  const failures = await page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--accent)'
    document.body.append(probe)
    const accent = getComputedStyle(probe).color
    probe.remove()
    const controls = document.querySelectorAll(
      'button, summary, select, option, input, article, .tabs > div, .layer, .preset-line, nav',
    )
    return [...controls].flatMap((el) => {
      if (!el.getClientRects().length && el.tagName !== 'OPTION') return []
      const css = getComputedStyle(el)
      const edges = ['Top', 'Bottom', 'Left', 'Right'].some((side) => {
        const width = css.getPropertyValue(
          'border-' + side.toLowerCase() + '-width',
        )
        const color = css.getPropertyValue(
          'border-' + side.toLowerCase() + '-color',
        )
        return (
          parseFloat(width) > 1 || (parseFloat(width) > 0 && color === accent)
        )
      })
      const shadow = [null, '::before', '::after'].some(
        (part) => getComputedStyle(el, part).boxShadow !== 'none',
      )
      return edges || shadow ? [el.outerHTML.slice(0, 120)] : []
    })
  })
  expect(failures).toEqual([])
}
for (const colorScheme of ['light', 'dark'] as const) {
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
  ]) {
    test(
      'interaction states ' + colorScheme + ' ' + width,
      async ({ page, browserName }) => {
        await page.setViewportSize({ width, height })
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
        await page.goto('/')
        await expect(page.getByText('Red Fuji')).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        async function capture(view: string) {
          if (process.env.REVIEW && browserName === 'chromium')
            await page.screenshot({
              path:
                'review/tone-' +
                width +
                '-' +
                colorScheme +
                '-' +
                view +
                '.png',
            })
        }
        const home = button(page, 'Home'),
          library = button(page, 'Library')
        await checkSurfaces(page)
        const normal = await fill(library)
        const selected = await fill(home)
        expect(selected).not.toBe(normal)
        const bounds = await library.boundingBox()
        await library.hover()
        const hovered = await fill(library)
        expect(hovered).not.toBe(normal)
        await page.mouse.down()
        const pressed = await fill(library)
        expect(pressed).not.toBe(hovered)
        expect(await library.boundingBox()).toEqual(bounds)
        await page.mouse.up()
        await expect(library).toHaveAttribute('aria-current', 'page')
        await page.mouse.move(0, 0)
        await expect.poll(() => fill(library)).toBe(selected)
        await library.focus()
        await page.keyboard.press('Shift+Tab')
        await expect(home).toBeFocused()
        await expect(home).toHaveCSS('outline-style', 'solid')
        expect(await library.boundingBox()).toEqual(bounds)
        await button(page, 'Samples').click()
        await checkSurfaces(page)
        await capture('library')
        await button(page, 'New canvas').click()
        if (width < 760)
          await page.getByRole('button', { name: /Presets/ }).click()
        const landscape = button(page, 'Landscape')
        await expect(landscape).toHaveAttribute('aria-pressed', 'true')
        const base = await fill(landscape)
        await landscape.hover()
        expect(await fill(landscape)).not.toBe(base)
        await checkSurfaces(page)
        await capture('presets')
        await page.keyboard.press('Escape')
        await page.getByText('Red Fuji').click()
        await expect(page.getByText('Saved locally')).toBeVisible()
        const undo = page.getByTitle('Undo', { exact: true })
        await expect(undo).toBeDisabled()
        await expect(undo).toHaveCSS('cursor', 'not-allowed')
        const disabled = await fill(undo)
        await undo.hover()
        expect(await fill(undo)).toBe(disabled)
        expect(
          Number(await undo.evaluate((el) => getComputedStyle(el).opacity)),
        ).toBeLessThan(1)
        if (width <= 1050)
          await page.getByTitle('Layers', { exact: true }).click()
        const layers = page.getByRole('complementary')
        await expect(layers).toBeVisible()
        await page.getByTitle('Add layer').click()
        const rows = layers.locator('.layer')
        const first = rows.first(),
          second = rows.nth(1)
        await expect(first).toHaveClass(/current/)
        expect(await fill(first)).not.toBe(await fill(second))
        expect(
          await fill(second.getByRole('button', { name: /^Visibility / })),
        ).toBe('rgba(0, 0, 0, 0)')
        const original = await second.boundingBox()
        await second.dispatchEvent('dragover')
        await expect(second).toHaveClass(/over/)
        expect(await second.boundingBox()).toEqual(original)
        await checkSurfaces(page)
        await first.dispatchEvent('dragend')
        await capture('layers')
        await page.getByTitle('Brushes panel').click()
        await button(page, 'Graphite').click()
        await expect(button(page, 'Graphite')).toHaveAttribute(
          'aria-pressed',
          'true',
        )
        await button(page, 'Favorite Graphite').click()
        await expect(button(page, 'Favorite Graphite')).toHaveAttribute(
          'aria-pressed',
          'true',
        )
        await page.mouse.move(0, 0)
        await checkSurfaces(page)
        await capture('brushes')
        await page.getByTitle('Colors panel').click()
        await checkSurfaces(page)
        await capture('colors')
      },
    )
  }
}
