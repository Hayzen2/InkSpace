import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import AxeBuilder from '@axe-core/playwright'

const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const create = (p: Page) => button(p, 'Create canvas')
async function choose(p: Page, label: string, option: string) {
  await p.getByRole('combobox', { name: label, exact: true }).click()
  await p.getByRole('option', { name: option, exact: true }).click()
}
const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const problems: string[] = []
  errors.set(page, problems)
  page.on('pageerror', (err) => problems.push(err.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
  page.on('response', (res) => {
    if (res.status() >= 400) problems.push(res.url())
  })
  await page.goto('/')
  await expect(page.getByText('Red Fuji')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await button(page, 'New canvas').click()
  await expect(create(page)).toBeVisible()
})
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]))

test('print units, resolution, aspect lock and orientation', async ({
  page: p,
}) => {
  const width = field(p, 'Width'),
    height = field(p, 'Height')
  await choose(p, 'Preset category', 'Print')
  await button(p, 'A4').click()
  await expect(p.getByText('2480 × 3508 px')).toBeVisible()
  await choose(p, 'Resolution', '600 DPI')
  await expect(p.getByText('4961 × 7016 px')).toBeVisible()
  await expect(create(p)).toBeDisabled()
  await choose(p, 'Resolution', '150 DPI')
  await choose(p, 'Units', 'cm')
  await expect(width).toHaveValue('21')
  await expect(height).toHaveValue('29.7')
  await choose(p, 'Units', 'inches')
  await width.fill('4')
  await height.fill('6')
  await choose(p, 'Resolution', '300 DPI')
  await expect(p.getByText('1200 × 1800 px')).toBeVisible()
  await choose(p, 'Units', 'px')
  await choose(p, 'Resolution', 'Custom')
  await field(p, 'Custom DPI').fill('240')
  await expect(width).toHaveValue('1200')
  await button(p, 'Landscape orientation').click()
  await expect(width).toHaveValue('1800')
  await button(p, 'Lock aspect ratio').click()
  await width.fill('900')
  await expect(height).toHaveValue('600')
  await button(p, 'Swap width and height').click()
  await height.fill('1500')
  await expect(width).toHaveValue('1000')
  await button(p, 'Portrait orientation').click()
  const paper = (await p.locator('.proof-paper').boundingBox())!
  expect(paper.width / paper.height).toBeCloseTo(2 / 3, 2)
  await field(p, 'Custom DPI').fill('0')
  await expect(create(p)).toBeDisabled()
})

test('search, comic guidance, invalid settings and memory warnings', async ({
  page: p,
}) => {
  await field(p, 'Search presets').fill('webtoon')
  await button(p, 'Webtoon strip').click()
  await expect(p.getByText(/Print-safe areas/)).toBeVisible()
  await field(p, 'Height').fill('10000')
  await expect(p.getByRole('alert')).toContainText('4096')
  await expect(create(p)).toBeDisabled()
  await button(p, 'Webtoon strip').click()
  await expect(create(p)).toBeEnabled()
  await choose(p, 'Preset category', 'Custom')
  await button(p, 'Custom size').click()
  for (const v of ['', '-1', '0', '2.5', '4097']) {
    await field(p, 'Width').fill(v)
    await expect(create(p)).toBeDisabled()
  }
  await field(p, 'Width').fill('4096')
  await field(p, 'Height').fill('4096')
  await expect(p.getByText('64.00 MiB / layer')).toBeVisible()
  await expect(p.getByText(/High memory use/)).toBeVisible()
  await expect(create(p)).toBeEnabled()
  await field(p, 'Project name').fill('   ')
  await expect(create(p)).toBeDisabled()
})

test('save, rename, reuse, recent settings and deletion', async ({
  page: p,
}) => {
  await field(p, 'Width').fill('606')
  await button(p, 'Transparent').click()
  await button(p, 'Save preset').click()
  await field(p, 'Preset name').fill('Test page')
  await button(p, 'Save').click()
  await button(p, 'Rename Test page').click()
  await field(p, 'Preset name').fill('Ink page')
  await button(p, 'Rename').click()
  await expect(button(p, 'Ink page')).toBeVisible()
  await p.reload()
  await button(p, 'New canvas').click()
  await choose(p, 'Preset category', 'Saved Presets')
  await button(p, 'Ink page').click()
  await expect(field(p, 'Width')).toHaveValue('606')
  await expect(button(p, 'Transparent')).toHaveAttribute('aria-pressed', 'true')
  await create(p).click()
  await expect(p.getByText('Saved locally')).toBeVisible()
  await button(p, 'New canvas').click()
  await choose(p, 'Preset category', 'Recent')
  await button(p, 'Ink page').click()
  await expect(field(p, 'Width')).toHaveValue('606')
  await choose(p, 'Preset category', 'Saved Presets')
  await button(p, 'Delete Ink page').click()
  await button(p, 'Delete').click()
  await expect(button(p, 'Ink page')).toHaveCount(0)
})

for (const transparent of [true, false])
  test(
    'document and PNG preserve ' +
      (transparent ? 'transparency' : 'custom color'),
    async ({ page: p }) => {
      await field(p, 'Project name').fill('Density test')
      await field(p, 'Width').fill('96')
      await field(p, 'Height').fill('48')
      await choose(p, 'Resolution', '350 DPI')
      await button(p, transparent ? 'Transparent' : 'Custom').click()
      if (!transparent)
        await field(p, 'Background color').evaluate((e: HTMLInputElement) => {
          e.value = '#14789a'
          e.dispatchEvent(new Event('input', { bubbles: true }))
        })
      await create(p).click()
      const canvas = p.locator('canvas')
      await expect(canvas).toHaveAttribute('width', '96')
      await expect(canvas).toHaveAttribute('height', '48')
      const pixel = () =>
        canvas.evaluate((c: HTMLCanvasElement) =>
          Array.from(c.getContext('2d')!.getImageData(0, 0, 1, 1).data),
        )
      const expected = transparent ? [0, 0, 0, 0] : [20, 120, 154, 255]
      await expect.poll(pixel).toEqual(expected)
      await expect(p.getByText('Saved locally')).toBeVisible()
      await p.reload()
      await p.getByText('Density test', { exact: true }).click()
      await expect.poll(pixel).toEqual(expected)
      async function download(name: string) {
        await button(p, 'Export').click()
        const file = p.waitForEvent('download')
        await button(p, name).click()
        return readFile(await (await file).path())
      }
      const project = JSON.parse(
        strFromU8(
          unzipSync(await download('Download .inkproj'))['project.json'],
        ),
      )
      expect(project).toMatchObject({
        dpi: 350,
        width: 96,
        height: 48,
        background: transparent ? 'transparent' : '#14789a',
      })
      const png = await download('Download PNG')
      const index = png.indexOf('pHYs')
      expect(index).toBeGreaterThan(0)
      expect(png.readUInt32BE(index + 4)).toBe(Math.round(350 / 0.0254))
      expect(
        await p.evaluate(async (data) => {
          const img = new Image()
          img.src = 'data:image/png;base64,' + data
          await img.decode()
          const ctx = document.createElement('canvas').getContext('2d')!
          ctx.drawImage(img, 0, 0)
          return Array.from(ctx.getImageData(0, 0, 1, 1).data)
        }, png.toString('base64')),
      ).toEqual(expected)
    },
  )

test('keyboard, focus restoration, and accessible dialog', async ({
  page: p,
  browserName,
}) => {
  await expect(field(p, 'Project name')).toBeFocused()
  await p.keyboard.press('Tab')
  await expect(field(p, 'Width')).toBeFocused()
  if (browserName === 'chromium') {
    const a = await new AxeBuilder({ page: p })
      .include('dialog.creation')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze()
    expect(
      a.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    ).toEqual([])
  }
  await p.keyboard.press('Escape')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await button(p, 'New canvas').focus()
  await p.keyboard.press('Enter')
  await p.keyboard.press('Escape')
  await expect(button(p, 'New canvas')).toBeFocused()
})

test('responsive canvas sheet and stable preview during edits', async ({
  page: p,
}) => {
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [1024, 768],
    [768, 1024],
    [430, 932],
    [390, 844],
    [360, 800],
    [800, 360],
  ]) {
    await p.setViewportSize({ width, height })
    await p.emulateMedia({ colorScheme: width % 3 === 0 ? 'dark' : 'light' })
    const dialog = p.getByRole('dialog')
    await expect(create(p)).toBeInViewport({ ratio: 1 })
    if (width < 760) {
      await p.getByRole('button', { name: /Presets/ }).click()
      await choose(p, 'Preset category', 'Digital')
      await button(p, '4K UHD').click()
    }
    const bounds = await create(p).boundingBox()
    await field(p, 'Width').fill('1000')
    await choose(p, 'Resolution', 'Custom')
    await button(p, 'Custom').click()
    await expect(field(p, 'Background color')).toBeVisible()
    await expect(create(p)).toHaveJSProperty('disabled', false)
    expect(await create(p).boundingBox()).toEqual(bounds)
    expect(
      await dialog.evaluate((el) =>
        [
          el,
          ...el.querySelectorAll(
            '.maker,.creation-scroll,.configuration,.sizing,.maker-bottom,.resolution,.backgrounds',
          ),
        ].every((n) => n.scrollWidth <= n.clientWidth + 1),
      ),
    ).toBe(true)
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width)
    await button(p, 'White').click()
    await choose(p, 'Resolution', '96 DPI')
  }
})

test('motion respects preference and edits keep a stable preview and footer', async ({
  page: p,
}) => {
  const dialog = p.getByRole('dialog')
  await expect(dialog).toHaveCSS('animation-name', 'none')
  await p.keyboard.press('Escape')
  await p.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' })
  await button(p, 'New canvas').click()
  await expect(dialog).toHaveCSS('animation-name', 'enter')
  await dialog.evaluate(async (el) => {
    await Promise.all(
      el.getAnimations({ subtree: true }).map((a) => a.finished),
    )
    const proof = el.querySelector('.proof')!,
      footer = el.querySelector('.maker-bottom')!
    const start = proof.getBoundingClientRect(),
      bottom = footer.getBoundingClientRect()
    const results = { frames: 0, unstable: 0, shift: 0 }
    Object.assign(window, { results })
    if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          results.shift += Reflect.get(entry, 'value')
      }).observe({ type: 'layout-shift' })
    }
    function sample() {
      const r = proof.getBoundingClientRect()
      results.frames++
      if (
        !el.isConnected ||
        r.x !== start.x ||
        r.y !== start.y ||
        r.width !== start.width ||
        r.height !== start.height ||
        footer.getBoundingClientRect().y !== bottom.y ||
        getComputedStyle(el).opacity !== '1' ||
        !proof.querySelector('.proof-paper')?.getBoundingClientRect().height
      )
        results.unstable++
      requestAnimationFrame(sample)
    }
    sample()
  })
  for (const name of [
    'Portrait',
    'Square',
    'Landscape',
    'Transparent',
    'White',
  ])
    await button(p, name).click()
  await p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
  const results = await p.evaluate(() => Reflect.get(window, 'results'))
  expect(results.frames).toBeGreaterThan(1)
  expect(results.unstable).toBe(0)
  expect(results.shift).toBe(0)
  await button(p, 'Cancel').click()
  await expect(dialog).toHaveCount(0)
})

test('looking at a size in another unit never changes it', async ({
  page: p,
}) => {
  const width = field(p, 'Width'),
    height = field(p, 'Height')
  await choose(p, 'Preset category', 'Print')
  await button(p, 'A4').click()
  await expect(p.getByText('210 × 297 mm at 300 DPI')).toBeVisible()
  await choose(p, 'Units', 'px')
  await expect(width).toHaveValue('2480')
  await expect(p.getByText('209.97 × 297.01 mm at 300 DPI')).toBeVisible()
  await choose(p, 'Units', 'inches')
  await expect(width).toHaveValue('8.2677')
  // Entering and leaving a field changes nothing either.
  await width.focus()
  await height.focus()
  await choose(p, 'Units', 'mm')
  await expect(width).toHaveValue('210')
  await expect(height).toHaveValue('297')
  // Editing one side leaves the other exactly as it was entered.
  await choose(p, 'Units', 'inches')
  await width.fill('8')
  await expect(p.getByText('2400 × 3508 px')).toBeVisible()
  await choose(p, 'Units', 'mm')
  await expect(height).toHaveValue('297')
  // With pixels shown, a new resolution keeps the pixels.
  await button(p, 'A4').click()
  await choose(p, 'Units', 'px')
  await choose(p, 'Resolution', '150 DPI')
  await expect(p.getByText('2480 × 3508 px')).toBeVisible()
  // Nothing is created while settings change.
  await expect(p.locator('canvas')).not.toHaveAttribute('width')
  await p.keyboard.press('Escape')
  await expect(p.getByText('Red Fuji')).toBeVisible()
})

test('sizes can be typed digit by digit and stay exact', async ({
  page: p,
}) => {
  const width = field(p, 'Width')
  await choose(p, 'Units', 'inches')
  await width.fill('')
  await width.pressSequentially('8.05')
  await expect(width).toHaveValue('8.05')
  await width.fill('')
  await width.pressSequentially('8.12345')
  await expect(width).toHaveValue('8.12345')
  await field(p, 'Height').click()
  await expect(width).toHaveValue('8.12345')
  // 0.3 mm at 127 DPI is 1.5 px, which rounds to 2.
  await choose(p, 'Units', 'mm')
  await choose(p, 'Resolution', 'Custom')
  await field(p, 'Custom DPI').fill('127')
  await width.fill('0.3')
  await field(p, 'Height').fill('0.3')
  await expect(p.getByText('2 × 2 px')).toBeVisible()
  await choose(p, 'Units', 'inches')
  await expect(width).toHaveValue('0.0118')
  await expect(p.getByText('2 × 2 px')).toBeVisible()
  await choose(p, 'Units', 'mm')
  await expect(width).toHaveValue('0.3')
})

test('messages are linked to the field they are about', async ({ page: p }) => {
  const alert = p.getByRole('alert')
  const cases: [string, string, string, string][] = [
    ['Width', '', 'Enter a width.', '1280'],
    ['Height', '2.5', 'Height in pixels must be a whole number.', '800'],
    ['Project name', '  ', 'Enter a project name.', 'Sketch'],
  ]
  for (const [name, bad, message, good] of cases) {
    await field(p, name).fill(bad)
    await expect(alert).toHaveText(message)
    await expect(field(p, name)).toHaveAttribute('aria-invalid', 'true')
    await expect(field(p, name)).toHaveAccessibleDescription(message)
    await expect(p.locator('[aria-invalid=true]')).toHaveCount(1)
    await field(p, name).fill(good)
    await expect(alert).toHaveCount(0)
    await expect(p.locator('[aria-invalid=true]')).toHaveCount(0)
  }
  await choose(p, 'Resolution', 'Custom')
  await field(p, 'Custom DPI').fill('2401')
  await expect(field(p, 'Custom DPI')).toHaveAccessibleDescription(
    'Enter a DPI from 1 to 2400.',
  )
})

test('edited presets, the B4 draft and search results are described', async ({
  page: p,
}) => {
  await field(p, 'Search presets').fill('manga')
  await expect(p.getByText('Presets found: 6')).toBeAttached()
  await button(p, 'Manga draft · B4').click()
  await expect(p.getByText(/Draft resolution/)).toBeVisible()
  await expect(p.getByText('2428 × 3439 px')).toBeVisible()
  await field(p, 'Search presets').fill('square')
  await button(p, 'Square').click()
  await expect(button(p, 'Square')).toHaveAttribute('aria-pressed', 'true')
  await field(p, 'Width').fill('64')
  await expect(button(p, 'Square')).toHaveAttribute('aria-pressed', 'false')
  await expect(p.locator('.preset-toggle strong')).toHaveText('Square, edited')
  await create(p).click()
  await expect(p.getByText('Saved locally')).toBeVisible()
  await button(p, 'New canvas').click()
  await choose(p, 'Preset category', 'Recent')
  await button(p, 'Custom size').click()
  await expect(field(p, 'Width')).toHaveValue('64')
  await expect(button(p, 'Square')).toHaveCount(0)
})

test.describe('cancelled and failed creation', () => {
  const recent = (p: Page) =>
    p.evaluate(() => localStorage.getItem('ink-recent-presets'))
  // Titles of the stored projects, read without the app.
  const projects = (p: Page) =>
    p.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const open = indexedDB.open('inkspace-local')
          open.onsuccess = () => {
            const all = open.result
              .transaction('projects')
              .objectStore('projects')
              .getAll()
            all.onsuccess = () => {
              open.result.close()
              resolve(all.result.map((r: { title: string }) => r.title).sort())
            }
          }
        }),
    )
  // Keeps project saves waiting until the returned function is called.
  async function holdSaves(p: Page) {
    await p.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('inkspace-local')
          open.onsuccess = () => {
            const tx = open.result.transaction('projects', 'readwrite')
            let released = false
            const ended = new Promise<void>((done) => {
              tx.oncomplete = () => {
                open.result.close()
                done()
              }
            })
            Object.assign(window, {
              release: () => {
                released = true
                return ended
              },
            })
            const next = () => {
              if (!released)
                tx.objectStore('projects').get('none').onsuccess = next
            }
            next()
            resolve()
          }
        }),
    )
    return () =>
      p.evaluate(() =>
        (window as unknown as { release: () => Promise<void> }).release(),
      )
  }
  async function make(p: Page, title: string, width = '320') {
    await field(p, 'Project name').fill(title)
    await field(p, 'Width').fill(width)
    await field(p, 'Height').fill('240')
    await create(p).click()
  }
  const tabs = (p: Page) =>
    p.getByRole('navigation', { name: 'Open documents' })
  async function draw(p: Page) {
    const box = (await p.locator('canvas').boundingBox())!
    await p.mouse.move(box.x + 40, box.y + 40)
    await p.mouse.down()
    await p.mouse.move(box.x + 90, box.y + 60, { steps: 4 })
    await p.mouse.up()
  }
  // An open project with a change whose save cannot finish yet.
  async function slowSave(p: Page) {
    await make(p, 'First')
    await expect(p.getByText('Saved locally')).toBeVisible()
    const release = await holdSaves(p)
    await draw(p)
    await button(p, 'New canvas').click()
    return release
  }

  for (const way of ['Escape', 'Cancel', 'Close dialog'])
    test(`closing with ${way} leaves no trace`, async ({ page: p }) => {
      const release = await slowSave(p)
      const before = await recent(p)
      await make(p, 'Second', '64')
      await expect(create(p)).toBeDisabled()
      if (way === 'Escape') await p.keyboard.press('Escape')
      else await button(p, way).click()
      await expect(p.getByRole('dialog')).toHaveCount(0)
      await release()
      await expect(p.getByText('Saved locally')).toBeVisible()
      await expect(p.locator('canvas')).toHaveAttribute('width', '320')
      await expect(tabs(p)).toContainText('First')
      await expect(tabs(p)).not.toContainText('Second')
      expect(await projects(p)).toEqual(['First'])
      expect(await recent(p)).toBe(before)
    })

  test('a dialog knows nothing of the one before it', async ({ page: p }) => {
    const release = await slowSave(p)
    await make(p, 'Second', '64')
    await expect(create(p)).toBeDisabled()
    await p.keyboard.press('Escape')
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await button(p, 'New canvas').click()
    await expect(p.getByRole('alert')).toHaveCount(0)
    await make(p, 'Third', '128')
    await release()
    await expect(p.locator('canvas')).toHaveAttribute('width', '128')
    await expect(p.getByText('Saved locally')).toBeVisible()
    await expect(tabs(p)).not.toContainText('Second')
    expect(await projects(p)).toEqual(['First', 'Third'])
  })

  test('opening another project wins over a pending creation', async ({
    page: p,
  }) => {
    await make(p, 'Other', '128')
    await expect(p.getByText('Saved locally')).toBeVisible()
    await button(p, 'New canvas').click()
    const release = await slowSave(p)
    await make(p, 'Second', '64')
    await expect(create(p)).toBeDisabled()
    // The dialog covers the tab, so it is activated from script.
    await tabs(p)
      .getByRole('button', { name: 'Other', exact: true })
      .evaluate((b: HTMLElement) => b.click())
    await release()
    await expect(p.locator('canvas')).toHaveAttribute('width', '128')
    await expect(p.getByRole('dialog')).toHaveCount(0)
    expect(await projects(p)).toEqual(['First', 'Other'])
  })

  test('pressing Create twice makes one project', async ({ page: p }) => {
    await field(p, 'Project name').fill('Once')
    await create(p).evaluate((b: HTMLElement) => {
      b.click()
      b.click()
    })
    await expect(p.getByText('Saved locally')).toBeVisible()
    expect(await projects(p)).toEqual(['Once'])
  })

  test('a failed allocation keeps the dialog, its values and the reason', async ({
    page: p,
  }) => {
    await make(p, 'First')
    await expect(p.getByText('Saved locally')).toBeVisible()
    await p.evaluate(() => {
      const real = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        ...args: unknown[]
      ) {
        return this.width === 777 ? null : Reflect.apply(real, this, args)
      } as typeof real
    })
    await button(p, 'New canvas').click()
    await make(p, 'Second', '777')
    const alert = p.getByRole('dialog').getByRole('alert')
    await expect(alert).toContainText('Not enough memory')
    // Longer than a passing notice stays.
    await p.waitForTimeout(6000)
    await expect(alert).toContainText('Not enough memory')
    await expect(field(p, 'Project name')).toHaveValue('Second')
    await expect(field(p, 'Width')).toHaveValue('777')
    await expect(p.locator('canvas')).toHaveAttribute('width', '320')
    expect(await projects(p)).toEqual(['First'])
    await field(p, 'Width').fill('64')
    await expect(alert).toHaveCount(0)
    await create(p).click()
    await expect(p.locator('canvas')).toHaveAttribute('width', '64')
  })

  test('storage failures before and after the new canvas opens', async ({
    page: p,
  }) => {
    await make(p, 'First')
    await expect(p.getByText('Saved locally')).toBeVisible()
    await p.evaluate(() => {
      const real = IDBObjectStore.prototype.put
      Object.assign(window, {
        repair: () => (IDBObjectStore.prototype.put = real),
      })
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'projects')
          throw new DOMException('Demo storage full', 'QuotaExceededError')
        return real.apply(this, args)
      }
    })
    // The open project cannot be saved, so it is not left.
    await draw(p)
    await button(p, 'New canvas').click()
    await make(p, 'Second', '64')
    await expect(p.getByRole('dialog').getByRole('alert')).toContainText(
      'storage full',
    )
    await expect(p.locator('canvas')).toHaveAttribute('width', '320')
    await p.keyboard.press('Escape')
    await p.evaluate(() =>
      (window as unknown as { repair: () => void }).repair(),
    )
    await draw(p)
    await expect(p.getByText('Saved locally')).toBeVisible()
    // Nothing is left to save, but the first save of the new one fails.
    await p.evaluate(() => {
      IDBObjectStore.prototype.put = () => {
        throw new DOMException('Demo storage full', 'QuotaExceededError')
      }
    })
    await button(p, 'New canvas').click()
    await make(p, 'Second', '64')
    await expect(p.getByText('Save failed')).toBeVisible()
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await expect(p.locator('canvas')).toHaveAttribute('width', '64')
    await expect(tabs(p)).toContainText('Second')
  })
})

test.describe('on a device with little memory', () => {
  // A reported 0.25 GiB gives Inkspace a budget of 64 MiB.
  test.beforeEach(async ({ page: p }) => {
    await p.addInitScript(() =>
      Object.defineProperty(navigator, 'deviceMemory', { value: 0.25 }),
    )
    await p.reload()
    await expect(p.getByText('Red Fuji')).toBeVisible()
    await button(p, 'New canvas').click()
  })

  test('a canvas over the limit is explained before it is created', async ({
    page: p,
  }) => {
    const alert = p.getByRole('dialog').getByRole('alert')
    await button(p, 'Large square').click()
    await expect(alert).toHaveText(
      'Needs about 192 MiB. The limit here is 64 MiB. Choose a smaller size.',
    )
    await expect(create(p)).toBeDisabled()
    // The settings can still be kept for another device.
    await button(p, 'Save preset').click()
    await field(p, 'Preset name').fill('Later')
    await button(p, 'Save').click()
    await expect(button(p, 'Later')).toBeVisible()
    // An invalid value matters more than memory.
    await field(p, 'Width').fill('5000')
    await expect(alert).toContainText('4096 px')
    await field(p, 'Width').fill('4000')
    await expect(alert).toContainText('Needs about')
    await field(p, 'Width').fill('1000')
    await expect(alert).toHaveCount(0)
    await create(p).click()
    await expect(p.locator('canvas')).toHaveAttribute('width', '1000')
  })

  test('the limit follows memory while the dialog is open', async ({
    page: p,
  }) => {
    const alert = p.getByRole('dialog').getByRole('alert')
    await create(p).click()
    await expect(p.getByText('Saved locally')).toBeVisible()
    await p.getByTitle('Add layer').click()
    await button(p, 'New canvas').click()
    // Fits next to a project with one layer, not with two.
    await field(p, 'Width').fill('2200')
    await field(p, 'Height').fill('2150')
    await expect(alert).toContainText('with the open project loaded')
    await expect(create(p)).toBeDisabled()
    // The dialog covers the panel, so its button is pressed from script.
    const press = (title: string) =>
      p.getByTitle(title).evaluate((b: HTMLElement) => b.click())
    p.once('dialog', (question) => question.accept())
    await press('Delete layer')
    await expect(alert).toHaveCount(0)
    await expect(create(p)).toBeEnabled()
    await press('Add layer')
    await expect(alert).toContainText('with the open project loaded')
    await expect(create(p)).toBeDisabled()
  })
})
