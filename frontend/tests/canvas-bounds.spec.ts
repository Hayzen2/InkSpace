import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import {
  documentAt,
  gap,
  matrixOf,
  middleOf,
  nextFrames,
  openArtwork,
  paintedSince,
  placeOf,
  placesOf,
  rememberPixels,
  viewport,
  zoomText,
  type Point,
} from './test-support/canvas-view'
import { outside } from './test-support/library-projects'
import {
  changeElsewhere,
  closeTab,
  goToLibrary,
  newCanvas,
  openProjects,
  switchTo,
  unsavedQuestion,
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
import { touch, type Touch } from './test-support/touches'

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
    await title(p, 'hand').click()
    const pan = async (by: number) => {
      const from = await middleOf(p)
      for (let i = 0; i < 3; i++)
        await dragTo(
          p,
          { x: from.x - by / 2, y: from.y - by / 2 },
          { x: from.x + by / 2, y: from.y + by / 2 },
        )
    }
    const zoomAndAngle = (await matrixOf(p)).slice(0, 4)
    const isCentred = async (width: number, height: number) => {
      await hasSize(p, width, height)
      const middle = await documentAt(p, await middleOf(p))
      expect(gap(middle, { x: width / 2, y: height / 2 })).toBeLessThan(1)
      expect((await matrixOf(p)).slice(0, 4)).toEqual(zoomAndAngle)
    }
    // The top left corner of the canvas goes out of sight.
    await pan(-300)
    await resize(p, 100, 100, 'Top left')
    await isCentred(100, 100)
    await title(p, 'Undo').click()
    await hasSize(p, 2000, 1500)
    await pan(-300)
    await title(p, 'Redo').click()
    await isCentred(100, 100)

    await title(p, 'Undo').click()
    await hasSize(p, 2000, 1500)
    await pan(-300)
    await viewport(p).focus()
    await startCropping(p)
    await typeFrame(p, [0, 0, 90, 110])
    await cropButton(p).click()
    await isCentred(90, 110)

    // Undo of growing can remove everything that is in sight.
    await resize(p, 2000, 1500, 'Top left')
    await pan(-300)
    await title(p, 'Undo').click()
    await isCentred(90, 110)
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
      'Removes 80 px on the right. Undo brings them back for 12 steps, until you delete or merge a layer or close the document.',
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

const bar = (p: Page) => p.getByRole('form', { name: 'Crop canvas' })
const frame = (p: Page) => p.locator('.crop-frame')
const cropButton = (p: Page) => bar(p).getByTitle('Crop', { exact: true })
const field = (p: Page, name: string) =>
  bar(p).getByRole('spinbutton', { name, exact: true })
const FIELDS = ['Left', 'Top', 'Width', 'Height']
async function frameOf(p: Page) {
  const values = await Promise.all(
    FIELDS.map((name) => field(p, name).inputValue()),
  )
  return values.map(Number)
}
async function typeFrame(p: Page, values: number[]) {
  // The size first, so there is room for the position.
  for (const i of [2, 3, 0, 1]) {
    await field(p, FIELDS[i]).fill(String(values[i]))
    await field(p, FIELDS[i]).blur()
  }
  expect(await frameOf(p)).toEqual(values)
}
async function startCropping(p: Page) {
  await p.keyboard.press('c')
  await expect(frame(p)).toBeFocused()
}
async function dragTo(p: Page, from: Point, to: Point) {
  await p.mouse.move(from.x, from.y)
  await p.mouse.down()
  await p.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2)
  await p.mouse.move(to.x, to.y)
  await p.mouse.up()
}
// Drags like a user and returns how far the browser says the pointer went, in document
// pixels. Firefox and WebKit cut the positions of a test to whole pixels of the screen.
async function dragAndMeasure(p: Page, from: Point, to: Point): Promise<Point> {
  await p.evaluate(() => {
    const reported: Record<string, { x: number; y: number }> = {}
    Object.assign(window, { reported })
    for (const type of ['pointerdown', 'pointermove'] as const)
      addEventListener(
        type,
        ({ buttons, clientX: x, clientY: y }) => {
          if (buttons) reported[type] = { x, y }
        },
        true,
      )
  })
  await dragTo(p, from, to)
  const { pointerdown, pointermove } = await p.evaluate(
    () => (window as unknown as { reported: Record<string, Point> }).reported,
  )
  const start = await documentAt(p, pointerdown)
  const end = await documentAt(p, pointermove)
  return { x: end.x - start.x, y: end.y - start.y }
}
// The bytes of a part of the canvas.
const partOf = (p: Page, part: number[]) =>
  canvas(p).evaluate(
    (c: HTMLCanvasElement, [x, y, width, height]) =>
      c.getContext('2d')!.getImageData(x, y, width, height).data.join(),
    part,
  )
const scene = {
  width: 160,
  height: 120,
  background: 'transparent',
  layers: [
    {
      fills: [
        [0, 0, 160, 120, 'rgb(20 120 220 / 37%)'],
        [13, 9, 71, 53, '#cc2233'],
        [66, 48, 80, 61, 'rgb(250 200 10 / 60%)'],
        [101, 17, 7, 90, '#114422'],
      ],
    },
  ],
} satisfies Parameters<typeof openArtwork>[1]

test.describe('cropping', () => {
  test('each handle crops exactly the chosen pixels in a turned and mirrored view', async ({
    page: p,
  }) => {
    test.slow()
    await openArtwork(p, scene)
    // The sides have handles only where they are long enough on the screen.
    for (const key of ['r', 'r', 'm', '+', '+']) await p.keyboard.press(key)
    const before = await pixels(p)
    const [left, top] = [23, 17]
    const [right, bottom] = [131, 98]
    const handles = [
      { from: [0, 0], to: [left, top] },
      { from: [80, 0], to: [80, top] },
      { from: [160, 0], to: [right, top] },
      { from: [160, 60], to: [right, 60] },
      { from: [160, 120], to: [right, bottom] },
      { from: [80, 120], to: [80, bottom] },
      { from: [0, 120], to: [left, bottom] },
      { from: [0, 60], to: [left, 60] },
    ]
    for (const { from, to } of handles) {
      await startCropping(p)
      const [start, end] = await placesOf(
        p,
        [from, to].map(([x, y]) => ({ x, y })),
      )
      const way = await dragAndMeasure(p, start, end)
      const edge = { x: from[0] + way.x, y: from[1] + way.y }
      const x = from[0] === 0 ? Math.round(edge.x) : 0
      const y = from[1] === 0 ? Math.round(edge.y) : 0
      const chosen = await frameOf(p)
      expect(chosen).toEqual([
        x,
        y,
        (from[0] === 160 ? Math.round(edge.x) : 160) - x,
        (from[1] === 120 ? Math.round(edge.y) : 120) - y,
      ])
      const wanted = await partOf(p, chosen)
      await cropButton(p).click()
      await hasSize(p, chosen[2], chosen[3])
      expect(await partOf(p, [0, 0, chosen[2], chosen[3]])).toBe(wanted)
      await title(p, 'Undo').click()
      await hasSize(p, 160, 120)
      expect(await pixels(p)).toBe(before)
    }
  })

  test('typing, dragging the frame and arrow keys set it', async ({
    page: p,
  }) => {
    await openArtwork(p, scene)
    await startCropping(p)
    await expect(bar(p)).toBeVisible()
    await typeFrame(p, [30, 20, 60, 40])
    await field(p, 'Left').fill('150')
    await expect(field(p, 'Left')).toHaveValue('100')
    await field(p, 'Left').fill('30')
    const [from, to] = await placesOf(p, [
      { x: 60, y: 40 },
      { x: 65, y: 33 },
    ])
    await dragTo(p, from, to)
    expect(await frameOf(p)).toEqual([35, 13, 60, 40])
    await p.keyboard.press('ArrowRight')
    await p.keyboard.press('Shift+ArrowDown')
    expect(await frameOf(p)).toEqual([36, 23, 60, 40])
    const before = await matrixOf(p)
    await p.keyboard.press('m')
    await p.keyboard.press('ArrowRight')
    expect(await frameOf(p)).toEqual([35, 23, 60, 40])
    expect(await matrixOf(p)).not.toEqual(before)
    await expect(frame(p)).toHaveAccessibleName(
      'Crop frame, 60 × 40 px, 35 px from the left, 23 px from the top',
    )
    const wanted = await partOf(p, [35, 23, 60, 40])
    await p.keyboard.press('Enter')
    await hasSize(p, 60, 40)
    expect(await partOf(p, [0, 0, 60, 40])).toBe(wanted)
    await expect(viewport(p)).toBeFocused()
  })

  test('the lock keeps the ratio of the frame', async ({ page: p }) => {
    await openArtwork(p, scene)
    await startCropping(p)
    await typeFrame(p, [10, 10, 90, 60])
    await title(p, 'Lock aspect ratio').click()
    await field(p, 'Width').fill('45')
    await expect(field(p, 'Height')).toHaveValue('30')
    await field(p, 'Height').fill('60')
    await expect(field(p, 'Width')).toHaveValue('90')
  })

  test('left, top, width and height can be typed at 360 px', async ({
    page: p,
  }) => {
    await p.setViewportSize({ width: 360, height: 760 })
    await openArtwork(p, { width: 4096, height: 1111 })
    const place = await viewport(p).boundingBox()
    await startCropping(p)
    expect(await viewport(p).boundingBox()).toEqual(place)
    await typeFrame(p, [1095, 10, 3001, 1101])
    for (const name of FIELDS) {
      const input = field(p, name)
      expect((await input.boundingBox())!.width).toBeGreaterThanOrEqual(44)
      // iOS zooms into fields with smaller text.
      await expect(input).toHaveCSS('font-size', '16px')
      expect(
        await input.evaluate((i: HTMLInputElement) => {
          const style = getComputedStyle(i)
          const text = document.createElement('canvas').getContext('2d')!
          text.font = `${style.fontSize} ${style.fontFamily}`
          const room =
            i.clientWidth -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight)
          return room - text.measureText('4096').width
        }),
      ).toBeGreaterThanOrEqual(0)
    }
    await cropButton(p).click()
    await hasSize(p, 3001, 1101)
  })

  test('a frame of 1 px can be moved and enlarged with a finger', async ({
    page: p,
  }) => {
    await openArtwork(p, scene)
    await startCropping(p)
    await typeFrame(p, [80, 60, 1, 1])
    const middle = await middleOf(p)
    const from = async (x: number, y: number) => {
      const place = await placeOf(p, { x, y })
      return [place.x - middle.x, place.y - middle.y] as const
    }
    const overlay = p.locator('.crop')
    await touch(
      p,
      [
        ['down', 1, ...(await from(80.5, 60.5))],
        ['move', 1, ...(await from(90.5, 50.5))],
        ['up', 1, 0, 0],
      ],
      'touch',
      overlay,
    )
    expect(await frameOf(p)).toEqual([90, 50, 1, 1])
    // The handle of the corner stands 22 px outside.
    const [x, y] = await from(91, 51)
    const [toX, toY] = await from(121, 71)
    await touch(
      p,
      [
        ['down', 1, x + 22, y + 22],
        ['move', 1, toX + 22, toY + 22],
        ['up', 1, 0, 0],
      ],
      'touch',
      overlay,
    )
    expect(await frameOf(p)).toEqual([90, 50, 31, 21])
  })

  test('two fingers during a frame change keep the frame and move the view', async ({
    page: p,
  }) => {
    await openArtwork(p, scene)
    await startCropping(p)
    await typeFrame(p, [40, 30, 80, 60])
    const before = await matrixOf(p)
    const send = (events: Touch[]) =>
      touch(p, events, 'touch', p.locator('.crop'))
    await send([
      ['down', 1, 0, 0],
      ['move', 1, 20, 0],
    ])
    const changed = await frameOf(p)
    expect(changed[0]).toBeGreaterThan(40)
    await send([
      ['down', 2, 100, 0],
      ['move', 2, 160, 30],
      ['up', 2, 0, 0],
      ['move', 1, 90, 90],
      ['up', 1, 0, 0],
    ])
    expect(await frameOf(p)).toEqual(changed)
    expect(await matrixOf(p)).not.toEqual(before)
  })

  test('navigation works and drawing, eyedropper, undo and redo do not', async ({
    page: p,
  }) => {
    await openArtwork(p, scene)
    await title(p, 'brush').click()
    const middle = await middleOf(p)
    for (const x of [0, 30]) await p.mouse.click(middle.x + x, middle.y)
    await title(p, 'Undo').click()
    await expect(title(p, 'Redo')).toBeEnabled()
    const color = await p
      .getByTitle('Colors')
      .locator('i')
      .getAttribute('style')
    await startCropping(p)
    await typeFrame(p, [40, 30, 80, 60])
    await rememberPixels(p)

    const moves = async (act: () => Promise<unknown>) => {
      const before = await matrixOf(p)
      await act()
      await expect.poll(() => matrixOf(p)).not.toEqual(before)
      expect(await frameOf(p)).toEqual([40, 30, 80, 60])
    }
    const pan = async (button: 'left' | 'middle') => {
      // Over a handle too.
      const at = await placeOf(p, { x: 40, y: 30 })
      await p.mouse.move(at.x, at.y)
      await p.mouse.down({ button })
      await p.mouse.move(at.x + 30, at.y + 20)
      await p.mouse.up({ button })
    }
    await moves(() => pan('middle'))
    await frame(p).focus()
    await p.keyboard.down(' ')
    await moves(() => pan('left'))
    await p.keyboard.up(' ')
    await moves(() => p.mouse.wheel(0, -200))
    for (const key of ['r', 'm', '1', '0'])
      await moves(() => p.keyboard.press(key))

    // The handles of a small frame are outside it, next to its corners.
    const outside = await placeOf(p, { x: 150, y: 60 })
    for (const tool of ['brush', 'picker', 'hand', 'zoom']) {
      await title(p, tool).click()
      const before = await matrixOf(p)
      await p.mouse.click(outside.x, outside.y)
      await dragTo(p, outside, { x: outside.x + 20, y: outside.y })
      expect(await matrixOf(p)).toEqual(before)
    }
    await frame(p).focus()
    await p.keyboard.press('Control+z')
    await p.keyboard.press('Control+y')
    for (const name of ['Undo', 'Redo'])
      await expect(title(p, name)).toBeDisabled()
    expect(await frameOf(p)).toEqual([40, 30, 80, 60])
    expect(await paintedSince(p)).toBeNull()

    await title(p, 'Cancel cropping').click()
    for (const name of ['Undo', 'Redo'])
      await expect(title(p, name)).toBeEnabled()
    expect(
      await p.getByTitle('Colors').locator('i').getAttribute('style'),
    ).toBe(color)
    await expect(viewport(p)).toBeFocused()
  })

  test('the hint leaves every handle of a fitted canvas free', async ({
    page: p,
  }) => {
    await openArtwork(p, { ...scene, width: 1280, height: 800 })
    for (const [width, height] of [
      [1280, 760],
      [1920, 1000],
    ]) {
      await p.setViewportSize({ width, height })
      await startCropping(p)
      const handles = p.locator('.crop-frame rect')
      await expect(async () => {
        // The page may not have noticed its new size yet, so the canvas is fitted again.
        await p.keyboard.press('0')
        await expect(handles).toHaveCount(8, { timeout: 500 })
        const hint = (await p.locator('.crop-hint').boundingBox())!
        for (const handle of await handles.all()) {
          const box = (await handle.boundingBox())!
          expect(box.y + box.height).toBeLessThanOrEqual(hint.y)
        }
      }).toPass({ timeout: 10_000 })
      await p.keyboard.press('Escape')
    }
  })

  test('Crop is off for the whole canvas', async ({ page: p }) => {
    await openArtwork(p, scene)
    await menu(p, 'Crop canvas')
    await expect(frame(p)).toBeFocused()
    await expect(cropButton(p)).toBeDisabled()
    await p.keyboard.press('Enter')
    expect(await frameOf(p)).toEqual([0, 0, 160, 120])
    await field(p, 'Width').fill('159')
    await expect(cropButton(p)).toBeEnabled()
    await field(p, 'Width').fill('160')
    await expect(cropButton(p)).toBeDisabled()
  })

  test('Escape cancels cropping first', async ({ page: p }) => {
    await p.setViewportSize({ width: 800, height: 700 })
    await openArtwork(p, scene)
    await p.keyboard.press('f')
    await expect(title(p, 'Exit canvas mode')).toBeVisible()
    await startCropping(p)
    await expect(title(p, 'Exit canvas mode')).toHaveCount(0)
    await p.keyboard.press('f')
    await expect(bar(p)).toBeVisible()
    await p.keyboard.press('Escape')
    await title(p, 'Layers').click()
    await viewport(p).focus()
    await startCropping(p)
    await typeFrame(p, [40, 30, 80, 60])
    const inspector = p.getByLabel('Inspector', { exact: true })
    // Also from a field.
    await field(p, 'Left').press('Escape')
    await expect(frame(p)).toHaveCount(0)
    await expect(inspector).toBeVisible()
    await hasSize(p, 160, 120)
    await p.keyboard.press('Escape')
    await expect(inspector).toHaveCount(0)
  })

  for (const [reason, act] of Object.entries({
    'opening a dialog': async (p: Page) => {
      await title(p, 'Studio menu').click()
      await p.keyboard.press('Escape')
    },
    'showing another document': async (p: Page) => {
      await switchTo(p, 'Other')
      await expect(frame(p)).toHaveCount(0)
      await switchTo(p, 'Artwork')
    },
    'leaving the studio': async (p: Page) => {
      await goToLibrary(p)
      await card(p, 'Artwork').getByRole('button').first().click()
    },
  }))
    test(`${reason} ends cropping`, async ({ page: p }) => {
      await openArtwork(p, scene)
      await newCanvas(p, 'Other')
      await switchTo(p, 'Artwork')
      await viewport(p).focus()
      await startCropping(p)
      await typeFrame(p, [40, 30, 80, 60])
      await act(p)
      await expect(frame(p)).toHaveCount(0)
      await expect(bar(p)).toHaveCount(0)
      await hasSize(p, 160, 120)
    })

  test('a question about unsaved work ends cropping and keeps the keys away', async ({
    page: p,
    context,
  }) => {
    await openProjects(p, context, ['A'], { autosave: false })
    await draw(p)
    const before = await pixels(p)
    await startCropping(p)
    await field(p, 'Width').fill('3')
    await closeTab(p, 'A')
    await expect(unsavedQuestion(p, 'A')).toBeVisible()
    await expect(frame(p)).toHaveCount(0)
    const view = await matrixOf(p)
    // The focus is on no button then, so a key could reach the studio.
    await p.evaluate(() => (document.activeElement as HTMLElement).blur())
    for (const key of ['r', 'm', '1', 'c', 'Enter']) await p.keyboard.press(key)
    expect(await matrixOf(p)).toEqual(view)
    await expect(frame(p)).toHaveCount(0)
    expect(await pixels(p)).toBe(before)
  })

  test('Enter opens a section of the inspector and does not crop', async ({
    page: p,
  }) => {
    await openArtwork(p, scene)
    await startCropping(p)
    await typeFrame(p, [40, 30, 80, 60])
    const section = p.locator('summary').filter({ hasText: 'Navigator' })
    const isOpen = () =>
      section.evaluate((s) => (s.parentElement as HTMLDetailsElement).open)
    const before = await isOpen()
    await section.focus()
    await p.keyboard.press('Enter')
    await expect.poll(isOpen).toBe(!before)
    await hasSize(p, 160, 120)
    expect(await frameOf(p)).toEqual([40, 30, 80, 60])
  })

  test('the pointer shows the handle under it before the first press', async ({
    page: p,
  }) => {
    await openArtwork(p, scene)
    const cursorAt = async (point: Point) => {
      const { x, y } = await placeOf(p, point)
      await p.mouse.move(x, y)
      return p
        .locator('svg.crop')
        .evaluate((element) => getComputedStyle(element).cursor)
    }
    const corner = { x: 160, y: 120 }
    await p.keyboard.press('f')
    await startCropping(p)
    expect(await cursorAt(corner)).toBe('nwse-resize')
    await p.keyboard.press('Escape')
    // The bars come back and move the canvas after a press in canvas mode.
    await p.keyboard.press('f')
    const middle = await middleOf(p)
    await p.mouse.click(middle.x, middle.y)
    await startCropping(p)
    await expect(title(p, 'Exit canvas mode')).toHaveCount(0)
    expect(await cursorAt(corner)).toBe('nwse-resize')
  })

  test('Escape in a field with a new value only cancels', async ({
    page: p,
  }) => {
    await openArtwork(p, scene)
    await startCropping(p)
    // Typed like a user: only then a browser reports the change as the field goes away.
    await field(p, 'Width').click()
    await p.keyboard.press('ControlOrMeta+a')
    await p.keyboard.type('90')
    await p.keyboard.press('Escape')
    await expect(frame(p)).toHaveCount(0)
    await nextFrames(p)
    // Read once, because a message goes away by itself.
    expect(await p.getByText(/null|undefined/).count()).toBe(0)
    await hasSize(p, 160, 120)
  })

  test('deleting or merging a layer says that canvas changes cannot be undone', async ({
    page: p,
  }) => {
    await openArtwork(p, { ...scene, layers: [{}, {}] })
    const asked: string[] = []
    p.on('dialog', (question) => {
      asked.push(question.message())
      void question.dismiss()
    })
    await title(p, 'Delete layer').click()
    await title(p, 'Merge down').click()
    expect(asked).toEqual([
      'Delete this layer? This clears all undo steps, so resizing and cropping cannot be undone.',
      'Merge down? This clears all undo steps, so resizing and cropping cannot be undone.',
    ])
  })

  test('replacing the document ends cropping', async ({ page: p, context }) => {
    const tool = await openProjects(p, context, ['One'])
    await viewport(p).focus()
    await startCropping(p)
    await typeFrame(p, [0, 0, 5, 5])
    await changeElsewhere(tool, 'One')
    const changed = p.getByRole('button', { name: 'Changed in another tab' })
    await expect(changed).toBeVisible()
    expect(await frameOf(p)).toEqual([0, 0, 5, 5])
    const old = await pixels(p)
    p.once('dialog', (question) => question.accept())
    await changed.click()
    await p.getByRole('button', { name: 'Open the newer version' }).click()
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => pixels(p)).not.toBe(old)
    await expect(frame(p)).toHaveCount(0)
  })

  test('a refused crop keeps its frame', async ({ page: p }) => {
    await openArtwork(p, scene)
    await startCropping(p)
    await typeFrame(p, [40, 30, 80, 60])
    const before = await pixels(p)
    // The browser gives no more canvases.
    await p.evaluate(() => {
      const { prototype } = HTMLCanvasElement
      const original = prototype.getContext
      prototype.getContext = (() => null) as typeof original
      Object.assign(window, {
        giveCanvases: () => (prototype.getContext = original),
      })
    })
    await cropButton(p).click()
    await expect(p.getByText('Not enough memory for this canvas')).toBeVisible()
    await p.evaluate(() =>
      (window as unknown as { giveCanvases(): void }).giveCanvases(),
    )
    expect(await frameOf(p)).toEqual([40, 30, 80, 60])
    await hasSize(p, 160, 120)
    expect(await pixels(p)).toBe(before)
    await cropButton(p).click()
    await hasSize(p, 80, 60)
  })

  test('says what is removed and until when it can come back', async ({
    page: p,
  }) => {
    await openArtwork(p, scene)
    await startCropping(p)
    await expect(
      p.getByText(
        'Pixels outside the frame are removed. Undo brings them back for 12 steps, until you delete or merge a layer or close the document.',
      ),
    ).toBeVisible()
  })

  for (const colorScheme of ['light', 'dark'] as const)
    test(`fits every width and passes axe in the ${colorScheme} theme`, async ({
      page: p,
    }) => {
      await p.emulateMedia({ colorScheme })
      await openArtwork(p, scene)
      for (const width of [360, 390, 430, 768, 1024, 1280, 1920]) {
        await p.setViewportSize({ width, height: 760 })
        // It opens and closes with the width, shortly after the page has changed.
        await expect(p.getByLabel('Inspector', { exact: true })).toHaveCount(
          width > 1050 ? 1 : 0,
        )
        await viewport(p).focus()
        const place = await viewport(p).boundingBox()
        await startCropping(p)
        expect(await viewport(p).boundingBox()).toEqual(place)
        const problems = await bar(p).evaluate((form) => {
          const found: string[] = []
          const outer = form.getBoundingClientRect()
          if (form.scrollWidth > form.clientWidth) found.push('scrolls')
          for (const element of form.querySelectorAll('input, button')) {
            const box = element.getBoundingClientRect()
            const name = element.getAttribute('aria-label') ?? element.outerHTML
            if (box.left < 0 || box.right > innerWidth)
              found.push(`${name} is cut off`)
            if (box.top < outer.top || box.bottom > outer.bottom)
              found.push(`${name} leaves the bar`)
            if (innerWidth <= 720 && element.matches('button'))
              if (Math.min(box.width, box.height) < 44)
                found.push(`${name} is small`)
          }
          return found
        })
        expect(problems, `${width} px`).toEqual([])
        if (width === 360 || width === 1280) {
          const { violations } = await new AxeBuilder({ page: p })
            .include('.crop-bar')
            .include('.viewport')
            .analyze()
          expect(violations).toEqual([])
        }
        await p.keyboard.press('Escape')
      }
    })
})

test('strokes, crops, resizes, property and layer changes undo in order', async ({
  page: p,
}) => {
  await openArtwork(p, scene)
  const look = async () => {
    const [width, height, picture] = [
      await canvas(p).getAttribute('width'),
      await canvas(p).getAttribute('height'),
      await pixels(p),
    ]
    return { size: `${width} × ${height}`, picture }
  }
  const setDpi = async (dpi: string) => {
    await menu(p, 'Canvas properties')
    await p.getByRole('combobox', { name: 'Resolution' }).click()
    await p.getByRole('option', { name: dpi, exact: true }).click()
    await button(p, 'Apply').click()
  }
  const setBackground = async (name: string) => {
    await menu(p, 'Canvas properties')
    await button(dialog(p, 'Canvas properties'), name).click()
    await button(p, 'Apply').click()
  }
  const dpiOf = async () => {
    await menu(p, 'Canvas properties')
    const text = await p
      .getByRole('combobox', { name: 'Resolution' })
      .innerText()
    await p.keyboard.press('Escape')
    return text
  }
  const steps: [string, () => Promise<unknown>][] = [
    ['stroke', () => draw(p, 0.3)],
    [
      'crop',
      async () => {
        await viewport(p).focus()
        await startCropping(p)
        await typeFrame(p, [31, 17, 101, 77])
        await cropButton(p).click()
        await hasSize(p, 101, 77)
      },
    ],
    ['DPI', () => setDpi('300 DPI')],
    [
      'stroke',
      async () => {
        // Adding a layer is no step, so it stays through undo and redo.
        await title(p, 'Add layer').click()
        await draw(p, 0.6)
      },
    ],
    ['background', () => setBackground('White')],
    ['resize', () => resize(p, 140, 90, 'Top left')],
    ['stroke', () => draw(p, 0.8)],
  ]
  const states = [{ ...(await look()), dpi: await dpiOf() }]
  for (const [, act] of steps) {
    await act()
    states.push({ ...(await look()), dpi: await dpiOf() })
  }
  expect(states.map(({ size }) => size)).toEqual([
    ...Array(2).fill('160 × 120'),
    ...Array(4).fill('101 × 77'),
    ...Array(2).fill('140 × 90'),
  ])
  expect(new Set(states.map(({ picture }) => picture)).size).toBe(7)

  // Undo of a stroke reads a PNG, and WebKit rounds translucent colors in it. So WebKit
  // is compared only over steps that keep their pixels as they are.
  const webkit = test.info().project.name === 'webkit'
  const matches = async (index: number, step: string) => {
    const { size, picture, dpi } = states[index]
    const [width, height] = size.split(' × ').map(Number)
    await hasSize(p, width, height)
    expect(await dpiOf(), step).toBe(dpi)
    if (!webkit) expect(await pixels(p), step).toBe(picture)
  }
  for (let i = steps.length; i > 0; i--) {
    const [step] = steps[i - 1]
    const held = await pixels(p)
    await title(p, 'Undo').click()
    await matches(i - 1, `undo of ${step}`)
    await title(p, 'Redo').click()
    await matches(i, `redo of ${step}`)
    if (step !== 'stroke') expect(await pixels(p), step).toBe(held)
    await title(p, 'Undo').click()
    await matches(i - 1, `second undo of ${step}`)
  }
  await expect(title(p, 'Undo')).toBeDisabled()
  await expect(p.getByRole('button', { name: /^Visibility / })).toHaveCount(2)
  for (const [i, [step]] of steps.entries()) {
    await title(p, 'Redo').click()
    await matches(i + 1, `redo of ${step} in order`)
  }
  await expect(title(p, 'Redo')).toBeDisabled()
})

test('a layer duplicated between undo and redo loses no pixel', async ({
  page: p,
}) => {
  await openArtwork(p, scene)
  await resize(p, 71, 53)
  await title(p, 'Undo').click()
  await hasSize(p, 160, 120)
  await title(p, 'Duplicate layer').click()
  const whole = await pixels(p)
  await title(p, 'Redo').click()
  await hasSize(p, 71, 53)
  const cut = await pixels(p)
  for (let round = 0; round < 3; round++) {
    await title(p, 'Undo').click()
    await hasSize(p, 160, 120)
    expect(await pixels(p)).toBe(whole)
    await title(p, 'Redo').click()
    await hasSize(p, 71, 53)
    expect(await pixels(p)).toBe(cut)
  }
})

// A crop keeps only what lies in the area that a layer counts as painted. A pixel beside
// that area would be missing after undo.
test('outside its painted area a layer is transparent', async ({ page: p }) => {
  test.slow()
  await openArtwork(p, { width: 700, height: 500, background: 'transparent' })
  await title(p, 'Brushes').click()
  await p.getByText('Brush settings').click()
  const middle = await middleOf(p)
  for (const [size, hardness, spacing] of [
    [1, 100, 18],
    [2, 0, 5],
    [7, 100, 18],
    [24, 50, 18],
    [61, 99, 160],
    [180, 0, 18],
    [300, 100, 18],
  ]) {
    await p.getByRole('slider', { name: 'Size' }).fill(String(size))
    await p.getByRole('slider', { name: 'hardness' }).fill(String(hardness))
    await p.getByRole('slider', { name: 'spacing' }).fill(String(spacing))
    // Uneven positions, so the edges of the tip fall between pixels.
    await p.mouse.move(middle.x - 40.3, middle.y - 31.7)
    await p.mouse.down()
    await p.mouse.move(middle.x + 22.6, middle.y + 9.2, { steps: 4 })
    await p.mouse.move(middle.x - 8.4, middle.y + 44.1, { steps: 3 })
    await p.mouse.up()
    const painted = await pixels(p)
    await resize(p, 1, 1, 'Top left')
    await title(p, 'Undo').click()
    await hasSize(p, 700, 500)
    expect(await pixels(p), `${size} px, hardness ${hardness}`).toBe(painted)
    await title(p, 'Undo').click()
    await expect(title(p, 'Undo')).toBeDisabled()
  }
})
