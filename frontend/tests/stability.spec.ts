import { expect, test } from '@playwright/test'

// Headless Chromium normally hides the classic scrollbars used on Windows.
test.use({
  launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
  reducedMotion: 'no-preference',
})

for (const [width, height] of [
  [1280, 660],
  [820, 800],
  [390, 780],
]) {
  test('stable gallery controls at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: width === 820 ? 'light' : 'dark' })
    await page.goto('/')
    await expect(page.getByText('Red Fuji')).toBeVisible()
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(document.getAnimations().map((a) => a.finished))
      const header = document.querySelector('.site')!
      const bounds = (selector: string) =>
        JSON.stringify(
          [...document.querySelectorAll(selector)].map((node) => {
            const { x, y, width, height } = node.getBoundingClientRect()
            return [x, y, width, height]
          }),
        )
      const site = '.site, .site button'
      const tools =
        '.library-title, .library-title button, .filters button, .search > *'
      const start = bounds(site)
      const footer = document.querySelector('.site-footer')!
      const size = (node: Element) => {
        const { width, height } = node.getBoundingClientRect()
        return width + 'x' + height
      }
      const footerSize = size(footer)
      let library = ''
      const issues = new Set<string>()
      function frame() {
        if (!header.isConnected || bounds(site) !== start)
          issues.add('header moved')
        if (getComputedStyle(header).opacity !== '1') issues.add('header faded')
        if (document.querySelector('.search')) {
          if (!library) library = bounds(tools)
          if (bounds(tools) !== library) issues.add('toolbar moved')
        }
        if (document.querySelector('.gallery [role=status], .toast'))
          issues.add('loading flash')
        const app = document.getElementById('app')!
        if (!footer.isConnected || size(footer) !== footerSize)
          issues.add('footer resized')
        else if (
          Math.abs(
            footer.getBoundingClientRect().bottom +
              app.scrollTop -
              app.getBoundingClientRect().top -
              app.scrollHeight,
          ) > 1
        )
          issues.add('footer detached')
        if (
          app.scrollWidth > app.clientWidth ||
          document.documentElement.scrollWidth > innerWidth
        )
          issues.add('horizontal overflow')
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
      Reflect.set(window, 'galleryIssues', issues)
    })
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true })
    const overflow = () =>
      page.locator('#app').evaluate((el) => el.scrollHeight > el.clientHeight)
    await button('Library').click()
    await button('Samples').click()
    const grid = await overflow()
    await page.getByTitle('List view').click()
    const list = await overflow()
    // Exercise both directions of the scrollbar change on wider screens.
    if (width > 720) expect(grid).not.toBe(list)
    else expect([grid, list]).toEqual([false, false])
    await page.getByTitle('Grid view').click()
    const search = page.getByLabel('Search projects')
    await search.fill('no match')
    await expect(page.getByText('No matches')).toBeVisible()
    await search.clear()
    await button('Recent').click()
    await button('Samples').click()
    await button('New canvas').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await button('Home').click()
    await expect(page.locator('.hero')).toBeVisible()
    await button('Library').click()
    await expect(page.locator('.search')).toBeVisible()
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    )
    expect(
      await page.evaluate(() =>
        Array.from(Reflect.get(window, 'galleryIssues')),
      ),
    ).toEqual([])
  })
}
