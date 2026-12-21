import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const problems: string[] = []
  errors.set(page, problems)
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(r.url())
  })
  page.on('requestfailed', (r) => problems.push(r.url()))
  await page.addInitScript(() => {
    const probe = { shift: 0, first: '' }
    Object.assign(window, { probe })
    if (PerformanceObserver.supportedEntryTypes.includes('layout-shift'))
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          hadRecentInput: boolean
          value: number
        })[])
          if (!e.hadRecentInput) probe.shift += e.value
      }).observe({ type: 'layout-shift', buffered: true })
    function check() {
      if (document.body?.querySelector('h1'))
        probe.first = getComputedStyle(document.documentElement).backgroundColor
      else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  })
  await page.goto('/')
  await expect(page.getByText('Red Fuji')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
})
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]))
test('local project lifecycle and offline editing', async ({
  page,
  context,
}) => {
  await button(page, 'New canvas').click()
  await page.getByLabel('Project name').fill('Cloud study')
  await button(page, 'Square').click()
  await button(page, 'Create canvas').click()
  await expect(page.locator('canvas')).toHaveAttribute('height', '1600')
  await expect(page.getByText('Saved locally')).toBeVisible()
  await title(page, 'Studio menu').click()
  await button(page, 'Library').click()
  await button(page, 'Local').click()
  await button(page, 'Options for Cloud study').click()
  await page.getByLabel('Project name').fill('Cloud sketch')
  await button(page, 'Rename').click()
  await button(page, 'Options for Cloud sketch').click()
  await button(page, 'Duplicate').click()
  await button(page, 'Options for Cloud sketch copy').click()
  page.once('dialog', (dialog) => dialog.accept())
  await button(page, 'Delete').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(1)
  await context.setOffline(true)
  await page
    .getByRole('article')
    .getByText('Cloud sketch', { exact: true })
    .click()
  await page.locator('canvas').click()
  await expect(title(page, 'Undo')).toBeEnabled()
  await expect(page.getByText('Saved locally')).toBeVisible()
  await context.setOffline(false)
})
const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
const title = (p: Page, t: string) => p.getByTitle(t, { exact: true })
const pixel = (p: Page) =>
  p
    .locator('canvas')
    .evaluate(
      (c: HTMLCanvasElement) =>
        c.getContext('2d')!.getImageData(640, 400, 1, 1).data[0],
    )
async function start(p: Page) {
  await button(p, 'Start drawing').click()
  await expect(p.getByText('Saved locally')).toBeVisible()
}
test('draw, erase, undo, redo, pen cancellation, local recovery and export', async ({
  page: p,
}) => {
  await start(p)
  const c = p.locator('canvas')
  await c.click()
  await expect.poll(() => pixel(p)).toBeLessThan(100)
  await p.keyboard.press('e')
  await c.click()
  await expect.poll(() => pixel(p)).toBe(255)
  await p.keyboard.press('Control+z')
  await expect.poll(() => pixel(p)).toBeLessThan(100)
  await p.keyboard.press('Control+y')
  await expect.poll(() => pixel(p)).toBe(255)
  await p.keyboard.press('b')
  const r = (await c.boundingBox())!
  const ev = {
    pointerId: 9,
    pointerType: 'pen',
    pressure: 0.8,
    clientX: r.x + r.width / 2,
    clientY: r.y + r.height / 2,
    button: 0,
  }
  await c.dispatchEvent('pointerdown', ev)
  await c.dispatchEvent('pointercancel', ev)
  await expect.poll(() => pixel(p)).toBeLessThan(100)
  await expect(p.getByText('Saved locally')).toBeVisible()
  const download = p.waitForEvent('download')
  await p.keyboard.press('Control+s')
  const d = await download
  expect(d.suggestedFilename()).toMatch(/inkproj$/)
  await p.reload()
  await p.getByText('Untitled illustration').click()
  await expect.poll(() => pixel(p)).toBeLessThan(100)
  await title(p, 'Studio menu').click()
  await button(p, 'Import project').click()
  await p.locator('input[type=file]').setInputFiles(await d.path())
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => pixel(p)).toBeLessThan(100)
})
test('stable canvas and controls, layer and viewport interactions', async ({
  page: p,
}) => {
  await start(p)
  const c = p.locator('canvas'),
    node = await c.elementHandle()
  await c.click()
  await expect.poll(() => pixel(p)).toBeLessThan(100)
  const bounds = () =>
    p
      .locator('.context,.status')
      .evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().toJSON()),
      )
  const initial = await bounds()
  await title(p, 'Add layer').click()
  await expect(button(p, 'Layer 2')).toBeVisible()
  await title(p, 'Duplicate layer').click()
  await title(p, 'Move down').click()
  await title(p, 'Lock layer').click()
  await expect(title(p, 'Lock layer')).toHaveAttribute('aria-pressed', 'true')
  await title(p, 'Brushes').click()
  await button(p, 'Graphite').click()
  await expect(p.getByRole('slider', { name: /Size/ })).toHaveValue('7')
  await p.getByRole('separator').press('ArrowLeft')
  await expect(p.getByRole('separator')).toHaveAttribute('aria-valuenow', '294')
  await title(p, 'Toggle inspector').click()
  await title(p, 'Zoom in').click()
  await p.keyboard.press('h')
  const before = (await c.boundingBox())!
  await p.mouse.move(550, 300)
  await p.mouse.down()
  await p.mouse.move(585, 310)
  await p.mouse.up()
  await expect
    .poll(async () => (await c.boundingBox())!.x)
    .toBeCloseTo(before.x + 35, 0)
  await title(p, 'Studio menu').click()
  await button(p, 'Preferences').click()
  await button(p, 'Midnight Ink').click()
  await p.keyboard.press('Escape')
  expect(await bounds()).toEqual(initial)
  await p.setViewportSize({ width: 768, height: 1024 })
  expect(
    await node!.evaluate((el) => el === document.querySelector('canvas')),
  ).toBe(true)
  expect(await pixel(p)).toBeLessThan(100)
})
test('library and mock account states', async ({ page: p }) => {
  // The Mock cloud dialog checks server readiness. This suite runs without a backend, and the
  // afterEach guard rejects any failed request, so the check gets a deterministic Actuator answer here;
  // the unavailable and degraded paths are covered by foundation.spec.ts.
  await p.route('**/api/health/readiness', (route) =>
    route.fulfill({
      contentType: 'application/vnd.spring-boot.actuator.v3+json',
      body: JSON.stringify({ status: 'UP' }),
    }),
  )
  await button(p, 'Library').click()
  await expect(p.getByText('Your first canvas awaits')).toBeVisible()
  await button(p, 'Mock cloud').click()
  await button(p, 'Sign in to demo').click()
  await p.getByLabel('Email').fill('error@example.com')
  await button(p, 'Sign in to demo').last().click()
  await expect(p.getByRole('alert')).toContainText('failed')
  await p.getByLabel('Email').fill('artist@example.com')
  await button(p, 'Sign in to demo').last().click()
  await expect(p.getByRole('dialog')).toContainText('Demo account')
  await p.keyboard.press('Escape')
  await title(p, 'List view').click()
  await p.getByPlaceholder('Search projects').fill('Fuji')
  await p.getByText('Red Fuji').click()
  await title(p, 'Studio menu').click()
  await button(p, 'Mock cloud').click()
  await expect(p.getByRole('dialog').getByRole('status')).toHaveText(
    'Inkspace server reachable. Cloud saving in this build is still simulated.',
  )
  await expect(p.getByRole('dialog')).toContainText('Session preview only')
  await button(p, 'Simulate upload').click()
  await expect(p.getByRole('dialog')).toContainText('Simulated')
  await button(p, 'Simulate upload').click()
  await expect(p.getByRole('dialog')).toContainText('Conflict')
})
test('mobile drawer, theme before paint, accessibility and layout shift', async ({
  page: p,
  browserName,
}) => {
  await p.setViewportSize({ width: 360, height: 800 })
  await title(p, 'Preferences').click()
  await expect(p.getByRole('dialog')).toBeVisible()
  await expect(title(p, 'Close dialog')).toBeFocused()
  await button(p, 'Midnight Ink').click()
  await p.keyboard.press('Escape')
  await p.reload()
  await expect(p.getByText('Red Fuji')).toBeVisible()
  const probe = () => p.evaluate(() => Reflect.get(window, 'probe'))
  await expect.poll(async () => (await probe()).first).toBe('rgb(20, 29, 34)')
  expect((await probe()).shift).toBeLessThanOrEqual(0.1)
  expect(
    await p.evaluate(
      () => getComputedStyle(document.querySelector('main')!).animationName,
    ),
  ).toBe('none')
  await button(p, 'New canvas').click()
  await button(p, 'Create canvas').click()
  await expect(p.getByText('Saved locally')).toBeVisible()
  for (const t of ['Colors', 'Layers', 'Brushes']) {
    const trigger = title(p, t)
    expect((await trigger.boundingBox())!.width).toBeGreaterThanOrEqual(44)
    await trigger.click()
    await expect(p.getByRole('complementary')).toBeVisible()
    await title(p, 'Close inspector').click()
  }
  if (browserName === 'chromium') {
    const result = await new AxeBuilder({ page: p })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze()
    expect(
      result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    ).toEqual([])
  }
})
