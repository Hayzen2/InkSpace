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
  type Point,
} from './test-support/canvas-view'
import { newCanvas, switchTo } from './test-support/open-documents'
import {
  button,
  canvas,
  isSaved,
  menu,
  startDrawing,
  title,
} from './test-support/studio-actions'

// Small, so its middle tells exactly where it was made.
async function chooseSmallBrush(p: Page) {
  await title(p, 'brush').click()
  await p.getByRole('slider', { name: 'Size' }).first().fill('5')
}

// Presses once and expects the dot on the document pixel that the browser shows there.
async function expectDotUnder(p: Page, client: Point) {
  await rememberPixels(p)
  await p.mouse.click(client.x, client.y)
  await expectDotAt(p, await documentAt(p, client))
}
async function expectDotAt(p: Page, wanted: Point) {
  const dot = (await paintedSince(p))!
  expect(dot).not.toBeNull()
  expect(gap(dot, wanted)).toBeLessThan(0.3)
  expect(dot.left).toBeLessThanOrEqual(Math.floor(wanted.x))
  expect(dot.right).toBeGreaterThanOrEqual(Math.floor(wanted.x))
  expect(dot.top).toBeLessThanOrEqual(Math.floor(wanted.y))
  expect(dot.bottom).toBeGreaterThanOrEqual(Math.floor(wanted.y))
}

async function panBy(p: Page, x: number, y: number) {
  const from = await middleOf(p)
  await title(p, 'hand').click()
  await p.mouse.move(from.x, from.y)
  await p.mouse.down()
  await p.mouse.move(from.x + x, from.y + y, { steps: 3 })
  await p.mouse.up()
}

test.describe('the pointer and the canvas', () => {
  test('a dot is under the pointer after every kind of view change', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await chooseSmallBrush(p)
    const middle = await middleOf(p)
    const spot = { x: middle.x + 61, y: middle.y - 37 }
    await expectDotUnder(p, spot)
    const changes: Record<string, () => Promise<unknown>> = {
      zoom: () => title(p, 'Zoom in').click(),
      pan: async () => {
        await panBy(p, 83, -41)
        await chooseSmallBrush(p)
      },
      'turn right': () => p.keyboard.press('r'),
      'turn left': async () => {
        for (let i = 0; i < 3; i++) await p.keyboard.press('Shift+R')
      },
      'mirror horizontally': () => p.keyboard.press('m'),
      'mirror vertically': () => p.keyboard.press('Shift+M'),
      fit: () => title(p, 'Fit canvas').click(),
    }
    for (const [name, change] of Object.entries(changes))
      await test.step(name, async () => {
        const before = await matrixOf(p)
        await change()
        expect(await matrixOf(p)).not.toEqual(before)
        await expectDotUnder(p, spot)
      })
  })

  test('the first press after a change uses the new view before it is painted', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await chooseSmallBrush(p)
    await rememberPixels(p)
    const middle = await middleOf(p)
    const spot = { x: middle.x + 90, y: middle.y + 45 }
    // All in one step, so the page cannot be updated in between.
    await canvas(p).evaluate((c, { x, y }) => {
      const key = (key: string, shiftKey = false) =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey }))
      key('r')
      key('r')
      key('m')
      key('M', true)
      key('+')
      const press = (type: string) =>
        c.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 1,
            pointerType: 'mouse',
            button: 0,
            clientX: x,
            clientY: y,
          }),
        )
      press('pointerdown')
      press('pointerup')
    }, spot)
    await expectDotAt(p, await documentAt(p, spot))
  })

  for (const deviceScaleFactor of [1, 1.5, 2])
    test(`elements in the sheet are where the mapping says, at pixel ratio ${deviceScaleFactor}`, async ({
      browser,
      baseURL,
    }) => {
      const context = await browser.newContext({
        baseURL,
        deviceScaleFactor,
        viewport: { width: 1403, height: 871 },
      })
      const p = await context.newPage()
      await startDrawing(p)
      const corners = [
        { x: 0, y: 0 },
        { x: 1280, y: 0 },
        { x: 1280, y: 800 },
        { x: 0, y: 800 },
        { x: 640, y: 400 },
      ]
      for (const keys of [[], ['r'], ['+', 'm'], ['r', 'Shift+M'], ['-']]) {
        for (const key of keys) await p.keyboard.press(key)
        await panBy(p, 17, -29)
        const [a, b, c, d, e, f] = await matrixOf(p)
        const origin = await viewport(p).evaluate((element) => {
          const { left, top } = element.getBoundingClientRect()
          return { x: left + element.clientLeft, y: top + element.clientTop }
        })
        const places = await placesOf(p, corners)
        corners.forEach(({ x, y }, i) =>
          expect(
            gap(places[i], {
              x: origin.x + a * x + c * y + e,
              y: origin.y + b * x + d * y + f,
            }),
          ).toBeLessThan(0.05),
        )
      }
      await chooseSmallBrush(p)
      const middle = await middleOf(p)
      await expectDotUnder(p, { x: middle.x - 40, y: middle.y + 30 })
      await context.close()
    })

  test('a colored pixel is found in the screenshot at the mapped place', async ({
    page: p,
  }) => {
    await openArtwork(p, {
      width: 60,
      height: 40,
      layers: [{ fills: [[37, 11, 1, 1, '#ff0000']] }],
    })
    for (let i = 0; i < 9; i++) await title(p, 'Zoom in').click()
    for (const key of ['r', 'r', 'm']) await p.keyboard.press(key)
    await panBy(p, 21, 13)
    await p.mouse.move(0, 0)
    const wanted = await placeOf(p, { x: 37.5, y: 11.5 })
    // The panels show small pictures of the same pixel.
    const clip = (await viewport(p).boundingBox())!
    const screenshot = await p.screenshot({ clip })
    const found = await p.evaluate(
      async (url) => {
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
        let [count, x, y] = [0, 0, 0]
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] < 200 || data[i + 1] > 90 || data[i + 2] > 90) continue
          count++
          x += ((i / 4) % canvas.width) + 0.5
          y += Math.floor(i / 4 / canvas.width) + 0.5
        }
        return { x: x / count, y: y / count, count }
      },
      `data:image/png;base64,${screenshot.toString('base64')}`,
    )
    // Browsers smooth the edges of the enlarged pixel, so only its middle is this red.
    expect(found.count).toBeGreaterThan(3)
    const place = { x: clip.x + found.x, y: clip.y + found.y }
    expect(gap(place, wanted)).toBeLessThan(1)
  })

  test('a border around the viewport does not shift strokes', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await p.addStyleTag({
      content: '.viewport { border: 3px solid red; border-left-width: 11px }',
    })
    await p.keyboard.press('r')
    await chooseSmallBrush(p)
    const middle = await middleOf(p)
    await expectDotUnder(p, { x: middle.x + 50, y: middle.y + 20 })
  })

  test('the eyedropper reads the color under the pointer', async ({
    page: p,
  }) => {
    await openArtwork(p, {
      width: 400,
      height: 300,
      layers: [
        {
          fills: [
            [40, 30, 40, 40, '#cc2244'],
            [320, 30, 40, 40, '#22aa66'],
            [40, 230, 40, 40, '#3355dd'],
          ],
        },
      ],
    })
    for (const key of ['r', 'r', 'r', 'm']) await p.keyboard.press(key)
    const chosen = () =>
      title(p, 'Colors')
        .locator('i')
        .evaluate((i) => getComputedStyle(i).backgroundColor)
    for (const [x, y, color] of [
      [60, 50, 'rgb(204, 34, 68)'],
      [340, 50, 'rgb(34, 170, 102)'],
      [60, 250, 'rgb(51, 85, 221)'],
    ] as const) {
      await title(p, 'picker').click()
      const place = await placeOf(p, { x, y })
      await p.mouse.click(place.x, place.y)
      await expect.poll(chosen).toBe(color)
    }
  })

  test('moving the inspector to the other side keeps strokes under the pointer', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await p.keyboard.press('r')
    await chooseSmallBrush(p)
    const before = (await viewport(p).boundingBox())!
    const middle = await middleOf(p)
    const shown = await documentAt(p, middle)
    await expectDotUnder(p, middle)
    await menu(p, 'Preferences')
    await p.getByLabel('Inspector on left').check()
    await p.keyboard.press('Escape')
    const after = (await viewport(p).boundingBox())!
    expect(after.x).not.toBe(before.x)
    expect(after.width).toBe(before.width)
    const moved = { x: middle.x + after.x - before.x, y: middle.y }
    expect(gap(await documentAt(p, moved), shown)).toBeLessThan(0.05)
    await expectDotUnder(p, { x: moved.x + 40, y: moved.y - 25 })
  })

  test('resizing the window keeps the point in the middle', async ({
    page: p,
  }) => {
    await startDrawing(p)
    for (const key of ['r', 'm', '+', '+']) await p.keyboard.press(key)
    await panBy(p, 60, 35)
    const middle = async () => {
      const box = (await viewport(p).boundingBox())!
      return documentAt(p, {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      })
    }
    const shown = await middle()
    await p.setViewportSize({ width: 1201, height: 733 })
    await expect.poll(async () => gap(await middle(), shown)).toBeLessThan(0.1)
    await chooseSmallBrush(p)
    await expectDotUnder(p, await middleOf(p))
  })

  test('moving the pointer reads no layout', async ({ page: p }) => {
    await p.addInitScript(() => {
      const reads: string[] = []
      Object.assign(window, { layoutReads: reads })
      const watch = (target: object, name: string) => {
        const found = Object.getOwnPropertyDescriptor(target, name)!
        const noted = { ...found }
        if (found.get)
          noted.get = function () {
            reads.push(name)
            return found.get!.call(this)
          }
        else
          noted.value = function (...args: unknown[]) {
            reads.push(name)
            return found.value.apply(this, args)
          }
        Object.defineProperty(target, name, noted)
      }
      watch(Element.prototype, 'getBoundingClientRect')
      watch(Element.prototype, 'getClientRects')
      for (const name of [
        'clientLeft',
        'clientTop',
        'clientWidth',
        'clientHeight',
        'scrollLeft',
        'scrollTop',
      ])
        watch(Element.prototype, name)
      for (const name of [
        'offsetLeft',
        'offsetTop',
        'offsetWidth',
        'offsetHeight',
      ])
        watch(HTMLElement.prototype, name)
      for (const name of ['offsetX', 'offsetY'])
        watch(MouseEvent.prototype, name)
      watch(DOMMatrixReadOnly.prototype, 'inverse')
    })
    await startDrawing(p)
    const middle = await middleOf(p)
    const during = async (tool: string) => {
      await title(p, tool).click()
      await p.mouse.move(middle.x, middle.y)
      await p.mouse.down()
      await nextFrames(p)
      const count = () =>
        p.evaluate(() => [
          ...(window as unknown as { layoutReads: string[] }).layoutReads,
        ])
      const before = (await count()).length
      for (let i = 1; i <= 10; i++)
        await p.mouse.move(middle.x + i * 4, middle.y + i * 2)
      const reads = (await count()).slice(before)
      await p.mouse.up()
      return reads
    }
    expect(await during('brush')).toEqual([])
    // Panning changes the matrix. Its inverse is only made when it is asked for.
    expect(await during('hand')).toEqual([])
  })
})

test('each document keeps its own view', async ({ page: p }) => {
  await startDrawing(p)
  await newCanvas(p, 'Second')
  await isSaved(p)
  for (const key of ['r', '+']) await p.keyboard.press(key)
  const second = await matrixOf(p)
  await switchTo(p, 'Untitled illustration')
  await p.keyboard.press('m')
  const first = await matrixOf(p)
  expect(first).not.toEqual(second)
  await switchTo(p, 'Second')
  expect(await matrixOf(p)).toEqual(second)
  await menu(p, 'Library')
  await expect(p.getByRole('heading', { name: 'Library' })).toBeVisible()
  await button(p, 'Studio').click()
  await expect(canvas(p)).toBeVisible()
  expect(await matrixOf(p)).toEqual(second)
  await switchTo(p, 'Untitled illustration')
  expect(await matrixOf(p)).toEqual(first)
})
