// Backend readiness in the Mock cloud dialog, and local-first drawing with no backend at all.
import { test, expect, type Page, type Route } from '@playwright/test'

const COPY = {
  checking: 'Checking the Inkspace server…',
  available:
    'Inkspace server reachable. Cloud saving in this build is still simulated.',
  degraded: 'Inkspace server reachable, but its storage or database is down.',
  unavailable: 'Inkspace server unavailable. Local work is unaffected.',
}
type Result = 'available' | 'degraded' | 'unavailable'

const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
const title = (p: Page, t: string) => p.getByTitle(t, { exact: true })
const status = (p: Page) => p.getByRole('dialog').getByRole('status')
const pixel = (p: Page) =>
  p
    .locator('canvas')
    .evaluate(
      (c: HTMLCanvasElement) =>
        c.getContext('2d')!.getImageData(640, 400, 1, 1).data[0],
    )

/** Answers a readiness request the way Actuator (or the proxy in front of it) would. */
function answer(route: Route, result: Result) {
  if (result === 'unavailable') return route.abort('connectionrefused')
  return route.fulfill({
    status: result === 'available' ? 200 : 503,
    contentType: 'application/vnd.spring-boot.actuator.v3+json',
    body: JSON.stringify({ status: result === 'available' ? 'UP' : 'DOWN' }),
  })
}

async function openCloud(p: Page) {
  await title(p, 'Studio menu').click()
  await p
    .getByRole('dialog')
    .getByRole('button', { name: 'Mock cloud', exact: true })
    .click()
  await expect(p.getByRole('dialog')).toContainText('Session preview only')
}

const pageErrors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  pageErrors.set(page, errors)
  page.on('pageerror', (e) => errors.push(e.message))
  // The WASM brush is optional; these tests pin the Canvas 2D fallback.
  await page.route('**/wasm/**', (route) => route.abort('connectionrefused'))
  await page.goto('/')
  await expect(page.getByText('Red Fuji')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
})
test.afterEach(({ page }) => expect(pageErrors.get(page)).toEqual([]))

for (const result of ['available', 'degraded', 'unavailable'] as const) {
  test(`readiness ${result} is shown in the Mock cloud dialog`, async ({
    page: p,
  }) => {
    await p.route('**/api/health/readiness', (route) => answer(route, result))
    await button(p, 'Start drawing').click()
    await openCloud(p)
    await expect(status(p)).toHaveText(COPY[result])
    await expect(p.getByRole('dialog')).toContainText('Mock cloud')
  })
}

test('a readiness check slower than 5 s shows unavailable', async ({
  page: p,
}) => {
  await p.route('**/api/health/readiness', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 7000))
    await answer(route, 'available').catch(() => {}) // already cancelled
  })
  await button(p, 'Start drawing').click()
  await openCloud(p)
  await expect(status(p)).toHaveText(COPY.checking)
  await expect(status(p)).toHaveText(COPY.unavailable, { timeout: 6500 })
})

test('the available text never claims that real cloud saving is on', () => {
  expect(COPY.available).toMatch(/simulated/i)
  expect(COPY.available).not.toMatch(
    /backed up|synced|saved (to|in) the cloud|cloud saving (is )?(on|enabled|active|available)/i,
  )
})

test('drawing, undo, local save, PNG export and mock upload work with every API call failing', async ({
  page: p,
}) => {
  await p.route('**/api/**', (route) => route.abort('connectionrefused'))
  await button(p, 'Start drawing').click()
  await expect(p.getByText('Saved locally')).toBeVisible()
  await expect(p.locator('.status')).toContainText('Canvas 2D')
  const c = p.locator('canvas')
  await c.click()
  await expect.poll(() => pixel(p)).toBeLessThan(100)
  await p.keyboard.press('Control+z')
  await expect.poll(() => pixel(p)).toBe(255)
  await p.keyboard.press('Control+y')
  await expect.poll(() => pixel(p)).toBeLessThan(100)
  await title(p, 'Studio menu').click()
  await button(p, 'Save locally').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(p.getByText('Saved locally')).toBeVisible()
  await title(p, 'Export artwork').click()
  const download = p.waitForEvent('download')
  await button(p, 'Download PNG').click()
  expect((await download).suggestedFilename()).toMatch(/\.png$/)
  await p.keyboard.press('Escape')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await openCloud(p)
  await expect(status(p)).toHaveText(COPY.unavailable)
  await button(p, 'Sign in to demo').click()
  await p.getByLabel('Email').fill('artist@example.com')
  await button(p, 'Sign in to demo').last().click()
  await expect(p.getByRole('dialog')).toContainText('Demo account')
  await p.keyboard.press('Escape')
  await openCloud(p)
  await button(p, 'Simulate upload').click()
  await expect(p.getByRole('dialog')).toContainText('Simulated')
})

for (const scheme of ['light', 'dark'] as const)
  for (const width of [390, 1440])
    test(`the dialog does not move or resize when the result arrives (${scheme}, ${width} px)`, async ({
      page: p,
    }) => {
      await p.emulateMedia({ colorScheme: scheme })
      await p.setViewportSize({ width, height: 900 })
      let release: (result: Result) => void = () => {}
      await p.route('**/api/health/readiness', (route) =>
        new Promise<Result>((resolve) => (release = resolve)).then((result) =>
          answer(route, result),
        ),
      )
      await button(p, 'Start drawing').click()
      for (const result of ['available', 'degraded', 'unavailable'] as const) {
        await openCloud(p)
        await expect(status(p)).toHaveText(COPY.checking)
        const dialog = p.getByRole('dialog')
        const before = await dialog.boundingBox()
        release(result)
        await expect(status(p)).toHaveText(COPY[result])
        expect(await dialog.boundingBox()).toEqual(before)
        await p.keyboard.press('Escape')
        await expect(p.getByRole('dialog')).toHaveCount(0)
      }
    })
