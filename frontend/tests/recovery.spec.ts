import { expect, test } from '@playwright/test'

test('storage failure keeps artwork available for export', async ({ page }) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Demo storage full', 'QuotaExceededError')
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start drawing' }).click()
  await expect(page.getByText('Save failed')).toBeVisible()
  await page.getByTitle('Studio menu').click()
  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('storage full')
  await page.keyboard.press('Escape')
  await expect(page.locator('canvas')).toBeVisible()
  await page.getByTitle('Export artwork').click()
  const file = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PNG' }).click()
  expect((await file).suggestedFilename()).toMatch(/\.png$/)
})

test('stable editor frames with motion enabled', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await page.getByText('Red Fuji').click()
  await expect(
    page.getByRole('button', { name: 'Layer 1', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('Saved locally')).toBeVisible()
  await page.evaluate(async () => {
    // "Saved locally" can be in the page before it is painted, and painting it
    // moves the text. The second frame starts after that paint.
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
    const canvas = document.querySelector('canvas')!
    const ctx = canvas.getContext('2d')!
    const sample = () => ctx.getImageData(680, 620, 1, 1).data.join(',')
    const pixel = sample()
    const state = { frames: 0, changed: 0, shift: 0 }
    Object.assign(window, { state })
    if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!Reflect.get(entry, 'hadRecentInput'))
            state.shift += Reflect.get(entry, 'value')
        }
      }).observe({ type: 'layout-shift' })
    }
    function check() {
      state.frames++
      if (!canvas.isConnected || !canvas.clientWidth || sample() !== pixel)
        state.changed++
      requestAnimationFrame(check)
    }
    check()
  })
  for (const t of ['eraser', 'brush', 'Colors', 'Brushes', 'Layers panel']) {
    await page.getByTitle(t, { exact: true }).click()
  }
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished))
  })
  const state = await page.evaluate(() => Reflect.get(window, 'state'))
  console.log('Editor frames', state)
  expect(state.frames).toBeGreaterThan(1)
  expect(state.changed).toBe(0)
  expect(state.shift).toBe(0)
})

test('pinch navigation leaves a clean layer and a single tap paints', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start drawing' }).click()
  await expect(page.getByText('Saved locally')).toBeVisible()
  const canvas = page.locator('canvas')
  const pixels = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL())
  const clean = await pixels()
  const before = (await canvas.boundingBox())!
  const event = (pointerId: number, clientX: number) => ({
    pointerType: 'touch',
    pointerId,
    button: 0,
    clientX,
    clientY: before.y + before.height / 2,
  })
  await canvas.dispatchEvent('pointerdown', event(11, 145))
  await canvas.dispatchEvent('pointerdown', event(12, 245))
  await canvas.dispatchEvent('pointermove', event(12, 290))
  await canvas.dispatchEvent('pointerup', event(11, 145))
  await canvas.dispatchEvent('pointerup', event(12, 290))
  await expect
    .poll(async () => (await canvas.boundingBox())!.width)
    .toBeGreaterThan(before.width)
  expect(await pixels()).toBe(clean)
  await canvas.dispatchEvent('pointerdown', event(13, 195))
  await canvas.dispatchEvent('pointerup', event(13, 195))
  await expect.poll(pixels).not.toBe(clean)
})
