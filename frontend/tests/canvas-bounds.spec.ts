import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import {
  documentAt,
  gap,
  matrixOf,
  middleOf,
  openArtwork,
  paintedSince,
  placeOf,
  rememberPixels,
  viewport,
  zoomText,
  type Point,
} from './test-support/canvas-view'
import { outside } from './test-support/library-projects'
import {
  closeTab,
  goToLibrary,
  newCanvas,
  switchTo,
} from './test-support/open-documents'
import {
  holdProjectChanges,
  watchProjectRequests,
} from './test-support/project-database'
import {
  button,
  bytesOf,
  canvas,
  card,
  contentOf,
  dialog,
  downloadFrom,
  draw,
  isSaved,
  menu,
  pixels,
  status,
  title,
} from './test-support/studio-actions'

const resizing = (p: Page) => dialog(p, 'Resize canvas')
const side = (p: Page, name: 'Width' | 'Height') =>
  p.getByLabel(`${name} (px)`, { exact: true })
const anchorAt = (p: Page, name: string) =>
  p.getByRole('radio', { name, exact: true })
const confirm = (p: Page) => button(resizing(p), 'Resize canvas')
const change = (p: Page) => resizing(p).locator('#canvas-change')

async function resize(
  p: Page,
  width: number,
  height: number,
  anchor = 'Centre',
) {
  await menu(p, 'Resize canvas')
  await side(p, 'Width').fill(String(width))
  await side(p, 'Height').fill(String(height))
  await anchorAt(p, anchor).check()
  await confirm(p).click()
  await expect(resizing(p)).toHaveCount(0)
  await hasSize(p, width, height)
}
async function hasSize(p: Page, width: number, height: number) {
  await expect(canvas(p)).toHaveCount(1)
  await expect(canvas(p)).toHaveAttribute('width', String(width))
  await expect(canvas(p)).toHaveAttribute('height', String(height))
}
async function projectOf(p: Page) {
  const file = await downloadFrom(p, async () => {
    await title(p, 'Export artwork').click()
    await button(p, 'Download .inkproj').click()
  })
  await p.keyboard.press('Escape')
  return contentOf(await bytesOf(file))
}
const colorAt = (p: Page, x: number, y: number) =>
  canvas(p).evaluate(
    (c: HTMLCanvasElement, [x, y]) => [
      ...c.getContext('2d')!.getImageData(x, y, 1, 1).data,
    ],
    [x, y],
  )
// The edges of everything that is not transparent, in document pixels.
const extentOf = (p: Page) =>
  canvas(p).evaluate((c: HTMLCanvasElement) => {
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    let [left, top, right, bottom] = [Infinity, Infinity, 0, 0]
    for (let i = 3; i < data.length; i += 4)
      if (data[i]) {
        const x = ((i - 3) / 4) % c.width
        const y = Math.floor((i - 3) / 4 / c.width)
        left = Math.min(left, x)
        top = Math.min(top, y)
        right = Math.max(right, x + 1)
        bottom = Math.max(bottom, y + 1)
      }
    return { left, top, right, bottom }
  })

// One block in the middle, so every anchor moves it to a place of its own.
const block = {
  width: 100,
  height: 80,
  background: 'transparent',
  layers: [{ fills: [[40, 30, 20, 10, '#cc2233']] }],
} satisfies Parameters<typeof openArtwork>[1]

// Opaque, translucent and transparent parts that reach every edge.
const picture = {
  width: 161,
  height: 121,
  background: 'transparent',
  layers: [
    {
      fills: [
        [0, 0, 80, 121, '#cc2233'],
        [60, 10, 101, 70, 'rgb(20 120 220 / 37%)'],
        [0, 100, 161, 21, 'rgb(250 200 10 / 3%)'],
      ],
    },
  ],
} satisfies Parameters<typeof openArtwork>[1]

test.describe('resizing', () => {
  test('every anchor keeps the artwork where it says', async ({ page: p }) => {
    await openArtwork(p, block)
    const names = [
      ['Top left', 'Top', 'Top right'],
      ['Left', 'Centre', 'Right'],
      ['Bottom left', 'Bottom', 'Bottom right'],
    ]
    for (const [row, line] of names.entries())
      for (const [column, name] of line.entries()) {
        // Odd differences: one direction grows and the other one shrinks.
        await resize(p, 133, 57, name)
        const x = 40 + [0, 16, 33][column]
        const y = 30 + [0, -11, -23][row]
        expect(await extentOf(p)).toEqual({
          left: x,
          top: y,
          right: x + 20,
          bottom: y + 10,
        })
        await title(p, 'Undo').click()
        await hasSize(p, 100, 80)
      }
  })

  test('undo and redo of a cut change no byte', async ({ page: p }) => {
    await openArtwork(p, picture)
    const before = await pixels(p)
    await resize(p, 90, 64)
    const after = await pixels(p)
    for (let round = 1; round <= 50; round++) {
      await title(p, 'Undo').click()
      if ([1, 12, 50].includes(round)) {
        await hasSize(p, 161, 121)
        expect(await pixels(p)).toBe(before)
      }
      await title(p, 'Redo').click()
      if ([1, 12, 50].includes(round)) {
        await hasSize(p, 90, 64)
        expect(await pixels(p)).toBe(after)
      }
    }
  })

  test('the kept artwork stays in place on the screen', async ({ page: p }) => {
    await openArtwork(p, { ...picture, width: 640, height: 480 })
    await p.keyboard.press('r')
    await p.keyboard.press('m')
    await title(p, 'Zoom out').click()
    // The place of the block's corner, before and after each change.
    const point = { x: 300, y: 200 }
    const place = await placeOf(p, point)
    const zoom = await zoomText(p)
    const moved = { x: 300 + 80, y: 200 - 45 }
    await resize(p, 800, 390)
    expect(gap(await placeOf(p, moved), place)).toBeLessThan(0.05)
    await title(p, 'Undo').click()
    await hasSize(p, 640, 480)
    expect(gap(await placeOf(p, point), place)).toBeLessThan(0.05)
    await title(p, 'Redo').click()
    await hasSize(p, 800, 390)
    expect(gap(await placeOf(p, moved), place)).toBeLessThan(0.05)
    expect(await zoomText(p)).toBe(zoom)
  })

  test('a canvas that would be completely outside is centred with the same zoom and angle', async ({
    page: p,
  }) => {
    await openArtwork(p, { ...picture, width: 2000, height: 1500 })
    await p.keyboard.press('r')
    await title(p, 'Actual size').first().click()
    // The top left corner of the canvas goes out of sight.
    await title(p, 'hand').click()
    const from = await middleOf(p)
    for (let i = 0; i < 3; i++) {
      await p.mouse.move(from.x + 200, from.y + 200)
      await p.mouse.down()
      await p.mouse.move(from.x - 100, from.y - 100, { steps: 3 })
      await p.mouse.up()
    }
    const before = await matrixOf(p)
    await resize(p, 100, 100, 'Top left')
    const middle = await documentAt(p, await middleOf(p))
    expect(gap(middle, { x: 50, y: 50 })).toBeLessThan(1)
    expect((await matrixOf(p)).slice(0, 4)).toEqual(before.slice(0, 4))
  })

  test('new area shows the present background', async ({ page: p }) => {
    await openArtwork(p, { ...block, background: '#ffffff' })
    await menu(p, 'Canvas properties')
    await button(dialog(p, 'Canvas properties'), 'Custom').click()
    await p.getByLabel('Background color').fill('#336699')
    await button(p, 'Apply').click()
    await resize(p, 140, 120)
    await expect.poll(() => colorAt(p, 1, 1)).toEqual([0x33, 0x66, 0x99, 255])
    expect(await colorAt(p, 138, 118)).toEqual([0x33, 0x66, 0x99, 255])
    expect(await colorAt(p, 65, 55)).toEqual([0xcc, 0x22, 0x33, 255])
  })

  test('a changed size is saved, opened again and exported', async ({
    page: p,
  }) => {
    await openArtwork(p, { ...picture, dpi: 300 })
    const before = await projectOf(p)
    await resize(p, 120, 200)
    await expect(status(p)).not.toHaveText('Saved locally')
    const shown = await pixels(p)
    await isSaved(p)
    await expect(p.locator('.tab-title')).toHaveCount(1)
    await p.reload()
    await button(p, 'Library').first().click()
    await card(p, 'Artwork').getByRole('button').first().click()
    await hasSize(p, 120, 200)
    const { layers, ...rest } = await projectOf(p)
    expect(rest).toEqual({
      ...before,
      width: 120,
      height: 200,
      layers: undefined,
    })
    const propertiesOf = (project: typeof before) =>
      project.layers.map((layer) => ({ ...layer, png: '' }))
    expect(propertiesOf({ ...before, layers })).toEqual(propertiesOf(before))
    // WebKit rounds translucent colors in the PNG it makes.
    if (test.info().project.name !== 'webkit')
      expect(await pixels(p)).toBe(shown)
    const png = await bytesOf(
      await downloadFrom(p, async () => {
        await title(p, 'Export artwork').click()
        await button(p, 'Download PNG').click()
      }),
    )
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([120, 200])
  })

  test('the history names the steps', async ({ page: p }) => {
    await openArtwork(p, block)
    await resize(p, 133, 57)
    await title(p, 'History panel').click()
    await expect(p.locator('.inspector-body')).toContainText(
      'Resize to 133 × 57',
    )
  })
})

test.describe('the resize dialog', () => {
  test('says what is added and removed, and the print size', async ({
    page: p,
  }) => {
    await openArtwork(p, { width: 1280, height: 800 })
    await menu(p, 'Resize canvas')
    await expect(side(p, 'Width')).toHaveValue('1280')
    await expect(side(p, 'Height')).toHaveValue('800')
    await expect(anchorAt(p, 'Centre')).toBeChecked()
    await expect(title(p, 'Lock aspect ratio')).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await expect(confirm(p)).toBeDisabled()
    await side(p, 'Width').fill('1600')
    await side(p, 'Height').fill('1200')
    await expect(change(p)).toContainText(
      'Adds 160 px left and right, 200 px above and below. Artwork is never stretched.',
    )
    await expect(change(p)).toContainText('423.33 × 317.5 mm')
    await side(p, 'Width').fill('1200')
    await anchorAt(p, 'Left').check()
    await expect(change(p)).toContainText(
      'Removes 80 px on the right. Undo brings them back while the step is among the last 12 and this document stays open.',
    )
  })

  test('the lock keeps the ratio, and a size from the list becomes the new one', async ({
    page: p,
  }) => {
    await openArtwork(p, { width: 300, height: 200 })
    await menu(p, 'Resize canvas')
    await title(p, 'Lock aspect ratio').click()
    await side(p, 'Width').fill('100')
    await expect(side(p, 'Height')).toHaveValue('67')
    await side(p, 'Width').fill('600')
    await expect(side(p, 'Height')).toHaveValue('400')
    await side(p, 'Height').fill('1')
    await expect(side(p, 'Width')).toHaveValue('2')
    await button(resizing(p), 'HD').click()
    await expect(side(p, 'Width')).toHaveValue('1920')
    await side(p, 'Height').fill('540')
    await expect(side(p, 'Width')).toHaveValue('960')
    // Too large a side is an error and is not cut down.
    await side(p, 'Height').fill('4000')
    await expect(side(p, 'Width')).toHaveValue('7111')
    await expect(change(p)).toHaveText(
      'Width is over the maximum of 4096 px. Reduce the size.',
    )
    await expect(side(p, 'Width')).toHaveAttribute('aria-invalid', 'true')
    await expect(confirm(p)).toBeDisabled()
  })

  for (const width of [360, 1280])
    test(`works by keyboard and passes axe at ${width} px`, async ({
      page: p,
    }) => {
      await p.setViewportSize({ width, height: 800 })
      await openArtwork(p, block)
      await menu(p, 'Resize canvas')
      const { violations } = await new AxeBuilder({ page: p })
        .include('dialog')
        .analyze()
      expect(violations).toEqual([])
      expect(
        await resizing(p).evaluate(
          (dialog) =>
            dialog.scrollWidth <= dialog.clientWidth &&
            dialog.getBoundingClientRect().right <= innerWidth,
        ),
      ).toBe(true)
      const { height } = (await resizing(p).boundingBox())!
      await anchorAt(p, 'Centre').focus()
      await p.keyboard.press('ArrowRight')
      await p.keyboard.press('ArrowDown')
      await expect(anchorAt(p, 'Bottom right')).toBeChecked()
      await expect(anchorAt(p, 'Bottom right')).toBeFocused()
      await p.keyboard.press('ArrowRight')
      await expect(anchorAt(p, 'Bottom right')).toBeChecked()
      await side(p, 'Width').fill('77')
      await side(p, 'Height').fill('91')
      expect((await resizing(p).boundingBox())!.height).toBe(height)
      await side(p, 'Height').press('Enter')
      await hasSize(p, 77, 91)
      expect(await extentOf(p)).toEqual({
        left: 17,
        top: 41,
        right: 37,
        bottom: 51,
      })
    })
})

// Everything that must still work on whichever canvas is on the screen now.
async function expectWorking(p: Page) {
  await expect(canvas(p)).toHaveCount(1)
  await title(p, 'brush').click()
  await title(p, 'Fit canvas').first().click()
  await rememberPixels(p)
  const client = await middleOf(p)
  const wanted = await documentAt(p, client)
  await p.mouse.click(client.x, client.y)
  const dot = (await paintedSince(p))!
  expect(gap(dot as Point, wanted)).toBeLessThan(0.7)
  const color = await colorAt(p, Math.floor(wanted.x), Math.floor(wanted.y))
  const hex =
    '#' +
    color
      .slice(0, 3)
      .map((part) => part.toString(16).padStart(2, '0'))
      .join('')
  await title(p, 'picker').click()
  await p.mouse.click(client.x, client.y)
  await expect(title(p, 'brush')).toHaveAttribute('aria-pressed', 'true')
  const swatch = title(p, 'Colors').locator('i')
  expect(
    await swatch.evaluate((i) => getComputedStyle(i).backgroundColor),
  ).toBe(`rgb(${color.slice(0, 3).join(', ')})`)
  expect(hex).toMatch(/^#[0-9a-f]{6}$/)
  await p.mouse.move(client.x, client.y)
  const zoom = await zoomText(p)
  await p.mouse.wheel(0, -200)
  await expect.poll(() => zoomText(p)).not.toBe(zoom)
  await title(p, 'Undo').click()
}

test('a change during a running save is stored completely by the next one', async ({
  page: p,
  context,
}) => {
  await openArtwork(p, { ...block, background: '#ffffff' })
  const tool = await outside(context)
  const release = await holdProjectChanges(tool, 'moved')
  await draw(p)
  const requests = await watchProjectRequests(p)
  await menu(p, 'Save locally')
  await requests.change()
  await p.keyboard.press('Escape')
  // The first save still waits for storage.
  await resize(p, 60, 50)
  const shown = await pixels(p)
  await release()
  await isSaved(p)
  await p.reload()
  await button(p, 'Library').first().click()
  await card(p, 'Artwork').getByRole('button').first().click()
  await hasSize(p, 60, 50)
  if (test.info().project.name !== 'webkit') expect(await pixels(p)).toBe(shown)
  expect(await projectOf(p)).toMatchObject({ width: 60, height: 50 })
})

test.describe('with little memory', () => {
  // A reported 0.0625 GiB gives Inkspace a budget of 16 MiB.
  test.beforeEach(({ page }) =>
    page.addInitScript(() =>
      Object.defineProperty(navigator, 'deviceMemory', { value: 0.0625 }),
    ),
  )
  // One layer needs 3.8 MiB, and the display as much again.
  const large = {
    width: 1000,
    height: 1000,
    layers: [{ fills: [[0, 0, 1000, 1000, '#cc2233']] }],
  } satisfies Parameters<typeof openArtwork>[1]
  const small = async (p: Page, name: string) => {
    await title(p, 'New canvas').click()
    await p.getByLabel('Project name').fill(name)
    await p.getByLabel('Width', { exact: true }).fill('400')
    await p.getByLabel('Height', { exact: true }).fill('400')
    await button(p, 'Create canvas').click()
    await hasSize(p, 400, 400)
  }

  test('a refused resize keeps its values and works after closing a document', async ({
    page: p,
  }) => {
    await openArtwork(p, block)
    await newCanvas(p, 'Second')
    await switchTo(p, 'Artwork')
    const before = await pixels(p)
    await menu(p, 'Resize canvas')
    await side(p, 'Width').fill('1300')
    await side(p, 'Height').fill('1100')
    await anchorAt(p, 'Bottom').check()
    await confirm(p).click()
    await expect(resizing(p).getByRole('alert')).toHaveText(
      /needs about \d+ MiB of canvas memory, and \d+ MiB are free\. 2 documents are open/,
    )
    await expect(side(p, 'Width')).toHaveValue('1300')
    await expect(side(p, 'Height')).toHaveValue('1100')
    await expect(anchorAt(p, 'Bottom')).toBeChecked()
    await p.keyboard.press('Escape')
    await hasSize(p, 100, 80)
    expect(await pixels(p)).toBe(before)
    await expect(title(p, 'Undo')).toBeDisabled()
    await isSaved(p)
    await switchTo(p, 'Second')
    await closeTab(p, 'Second')
    await resize(p, 1300, 1100, 'Bottom')
  })

  test('a refused undo says whether closing documents helps', async ({
    page: p,
  }) => {
    await openArtwork(p, large)
    const before = await pixels(p)
    await resize(p, 100, 100)
    await title(p, 'Add layer').click()
    const after = await pixels(p)
    const answer = p.getByRole('status').filter({ hasText: 'Undo of' })
    const facts =
      /^Undo of “Resize to 100 × 100” needs about \d+ MiB of canvas memory, and \d+ MiB are free\. Nothing was changed\. /
    const isRefused = async (advice: string) => {
      // Every attempt explains itself.
      for (const attempt of [
        () => title(p, 'Undo').click(),
        () => p.keyboard.press('Control+z'),
      ]) {
        await attempt()
        await expect(answer).toHaveText(facts)
        await expect(answer).toContainText(advice)
        await expect(answer).not.toContainText(/layer/i)
      }
      await hasSize(p, 100, 100)
      expect(await pixels(p)).toBe(after)
      await expect(title(p, 'Undo')).toBeEnabled()
    }

    await small(p, 'Second')
    await switchTo(p, 'Artwork')
    await isRefused('2 documents are open. Close one or more and try again.')
    await switchTo(p, 'Second')
    await isSaved(p)
    await closeTab(p, 'Second')
    await title(p, 'Undo').click()
    await hasSize(p, 1000, 1000)
    expect(await pixels(p)).toBe(before)
    await title(p, 'Redo').click()
    await hasSize(p, 100, 100)

    await title(p, 'Add layer').click()
    await isRefused(
      'No other document is open that could be closed. Drawing, saving and exporting still work.',
    )
    await small(p, 'Third')
    await switchTo(p, 'Artwork')
    await isRefused(
      'Closing other documents would not be enough. Drawing, saving and exporting still work.',
    )
    // The step is still there, and work goes on.
    await title(p, 'History panel').click()
    await expect(p.locator('.inspector-body')).toContainText(
      'Resize to 100 × 100',
    )
    await draw(p)
    await isSaved(p)
  })
})

test('stopping the app leaves no canvas and nothing that reacts', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    const made: HTMLCanvasElement[] = []
    Object.assign(window, { made })
    const create = document.createElement.bind(document)
    document.createElement = ((name: string, options?: object) => {
      const element = create(name, options)
      if (element instanceof HTMLCanvasElement) made.push(element)
      return element
    }) as typeof document.createElement
  })
  const problems: string[] = []
  p.on('pageerror', (error) => problems.push(error.message))
  await openArtwork(p, picture)
  for (let round = 0; round < 3; round++) {
    await resize(p, 90, 64)
    await title(p, 'Undo').click()
    await hasSize(p, 161, 121)
  }
  await isSaved(p)
  const left = await p.evaluate(() => {
    const root = document.querySelector('#app') as Element & {
      __vue_app__: { unmount(): void }
    }
    root.__vue_app__.unmount()
    const { made } = window as unknown as { made: HTMLCanvasElement[] }
    return {
      shown: document.querySelectorAll('canvas').length,
      pixels: made.reduce((sum, c) => sum + c.width * c.height, 0),
      made: made.length,
    }
  })
  expect(left.made).toBeGreaterThan(5)
  expect(left).toMatchObject({ shown: 0, pixels: 0 })
  await p.setViewportSize({ width: 900, height: 700 })
  await p.mouse.move(300, 300)
  await p.mouse.down()
  await p.mouse.move(350, 320)
  await p.mouse.up()
  for (const key of ['b', 'r', 'f', 'Control+z', 'Control+Shift+z'])
    await p.keyboard.press(key)
  await p.waitForTimeout(300)
  expect(problems).toEqual([])
})

test('the studio works after 1 and 25 exchanged canvases', async ({
  page: p,
}) => {
  test.slow()
  // The middle stays free, so a dot there is not mixed with other colors.
  await openArtwork(p, {
    width: 161,
    height: 121,
    layers: [{ fills: [[0, 0, 40, 121, '#22aa66']] }],
  })
  await newCanvas(p, 'Second')
  await switchTo(p, 'Artwork')
  for (const rounds of [1, 24]) {
    for (let round = 0; round < rounds; round++) {
      await resize(p, 90, 64)
      await title(p, 'Undo').click()
      await hasSize(p, 161, 121)
    }
    await expectWorking(p)
    await switchTo(p, 'Second')
    await expectWorking(p)
    await switchTo(p, 'Artwork')
    await hasSize(p, 161, 121)
    await expectWorking(p)
    await isSaved(p)
    await closeTab(p, 'Artwork')
    await goToLibrary(p)
    await card(p, 'Artwork').getByRole('button').first().click()
    await hasSize(p, 161, 121)
    await expectWorking(p)
  }
  await isSaved(p)
  await p.reload()
  await button(p, 'Library').first().click()
  await card(p, 'Artwork').getByRole('button').first().click()
  await hasSize(p, 161, 121)
  await expectWorking(p)
  await expect(viewport(p).locator('canvas')).toHaveCount(1)
})
