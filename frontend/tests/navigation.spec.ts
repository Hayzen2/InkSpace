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
import { newCanvas, switchTo, tab } from './test-support/open-documents'
import {
  button,
  bytesOf,
  canvas,
  contentOf,
  downloadFrom,
  draw,
  isSaved,
  menu,
  pixels,
  startDrawing,
  status,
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
      fit: () => button(p.locator('.status'), 'Fit canvas').click(),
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
    // Panning changes the view, and the navigator needs the inverse of each new matrix
    // once. Nothing else is made or read.
    const panning = await during('hand')
    expect(panning.filter((name) => name !== 'inverse')).toEqual([])
    expect(panning.length).toBeLessThanOrEqual(10)
    await button(p, 'Close inspector').click()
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

// Sends one wheel event and says whether the browser may still react to it.
const wheel = (
  p: Page,
  at: Point,
  event: { deltaY: number; deltaMode?: number; ctrlKey?: boolean },
) =>
  p.evaluate(
    ({ at, event }) =>
      document.elementFromPoint(at.x, at.y)!.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: at.x,
          clientY: at.y,
          ...event,
        }),
      ),
    { at, event },
  )
const cannotUndo = (p: Page) => expect(title(p, 'Undo')).toBeDisabled()
// How far the canvas moves on the screen.
async function movedBy(p: Page, act: () => Promise<unknown>) {
  const before = await placeOf(p, { x: 0, y: 0 })
  await act()
  const after = await placeOf(p, { x: 0, y: 0 })
  return { x: after.x - before.x, y: after.y - before.y }
}
async function drag(
  p: Page,
  way: Point,
  button: 'left' | 'middle' = 'left',
  whileDown = async () => {},
) {
  const from = await middleOf(p)
  await p.mouse.move(from.x, from.y)
  await p.mouse.down({ button })
  await p.mouse.move(from.x + way.x / 2, from.y + way.y / 2)
  await whileDown()
  await p.mouse.move(from.x + way.x, from.y + way.y)
  await p.mouse.up({ button })
}
const WAY = { x: 70, y: -40 }
function expectWay(moved: Point, way = WAY) {
  expect(gap(moved, way)).toBeLessThan(0.05)
}

test.describe('zooming at the pointer', () => {
  test('the wheel keeps the point under the pointer, also at the limits', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await p.keyboard.press('r')
    const middle = await middleOf(p)
    const spot = { x: middle.x + 130, y: middle.y - 85 }
    const wanted = await documentAt(p, spot)
    await p.mouse.move(spot.x, spot.y)
    const before = await matrixOf(p)
    await p.mouse.wheel(0, -120)
    await expect.poll(() => matrixOf(p)).not.toEqual(before)
    const stays = async () => {
      const place = await placeOf(p, wanted)
      expect(gap(place, spot)).toBeLessThan(0.05)
    }
    await stays()
    for (let i = 0; i < 200; i++)
      await wheel(p, spot, { deltaY: i < 100 ? -3 : 3 })
    await stays()
    for (const [deltaY, limit] of [
      [-300, '600%'],
      [300, '5%'],
    ] as const) {
      for (let i = 0; i < 25; i++) await wheel(p, spot, { deltaY })
      expect(await zoomText(p)).toBe(limit)
      await stays()
      const reached = await matrixOf(p)
      await wheel(p, spot, { deltaY })
      expect(await matrixOf(p)).toEqual(reached)
    }
    // Lines and pages are longer than pixels.
    const zoomed = async (deltaMode: number) => {
      await button(p.locator('.status'), 'Fit canvas').click()
      const [a] = await matrixOf(p)
      await wheel(p, spot, { deltaY: -1, deltaMode })
      return (await matrixOf(p))[0] / a
    }
    const [pixel, line, whole] = [
      await zoomed(0),
      await zoomed(1),
      await zoomed(2),
    ]
    expect(pixel).toBeGreaterThan(1)
    expect(line).toBeGreaterThan(pixel)
    expect(whole).toBeGreaterThan(line)
  })

  test('Ctrl and wheel zoom the canvas, not the page', async ({ page: p }) => {
    await startDrawing(p)
    const middle = await middleOf(p)
    const spot = { x: middle.x - 60, y: middle.y + 90 }
    const wanted = await documentAt(p, spot)
    const before = await matrixOf(p)
    expect(await wheel(p, spot, { deltaY: -5, ctrlKey: true })).toBe(false)
    const zoomed = await matrixOf(p)
    expect(zoomed[0]).toBeGreaterThan(before[0] * 1.03)
    expect(gap(await placeOf(p, wanted), spot)).toBeLessThan(0.1)
    const page = () =>
      p.evaluate(() => [devicePixelRatio, visualViewport!.scale, scrollY])
    const shown = await page()
    await p.mouse.move(spot.x, spot.y)
    await p.keyboard.down('Control')
    await p.mouse.wheel(0, -100)
    await expect.poll(() => matrixOf(p)).not.toEqual(zoomed)
    await p.keyboard.up('Control')
    expect(await page()).toEqual(shown)
  })

  test('the Zoom tool zooms at the selected point', async ({ page: p }) => {
    await startDrawing(p)
    await title(p, 'zoom').click()
    const middle = await middleOf(p)
    const spot = { x: middle.x + 120, y: middle.y + 40 }
    const wanted = await documentAt(p, spot)
    const [before] = await matrixOf(p)
    await p.mouse.click(spot.x, spot.y)
    const [zoomed] = await matrixOf(p)
    expect(zoomed / before).toBeCloseTo(1.25, 6)
    expect(gap(await placeOf(p, wanted), spot)).toBeLessThan(0.1)
    await p.keyboard.down('Shift')
    await p.mouse.click(spot.x, spot.y)
    await p.keyboard.up('Shift')
    expect((await matrixOf(p))[0]).toBeLessThan(zoomed)
    expect(gap(await placeOf(p, wanted), spot)).toBeLessThan(0.1)
    await cannotUndo(p)
  })
})

test.describe('panning', () => {
  test("Space, the middle button and the hand tool pan by the pointer's way", async ({
    page: p,
  }) => {
    await startDrawing(p)
    for (const key of ['r', 'm']) await p.keyboard.press(key)
    await viewport(p).focus()
    await p.keyboard.down('Space')
    expectWay(await movedBy(p, () => drag(p, WAY)))
    await p.keyboard.up('Space')
    expectWay(await movedBy(p, () => drag(p, WAY, 'middle')))
    await title(p, 'hand').click()
    expectWay(await movedBy(p, () => drag(p, WAY)))
    await cannotUndo(p)
    // Afterwards the brush draws again.
    await title(p, 'brush').click()
    await drag(p, WAY)
    await expect(title(p, 'Undo')).toBeEnabled()
  })

  test('releasing Space during a pan does not end it', async ({ page: p }) => {
    await startDrawing(p)
    await viewport(p).focus()
    await p.keyboard.down('Space')
    const moved = await movedBy(p, () =>
      drag(p, WAY, 'left', () => p.keyboard.up('Space')),
    )
    expectWay(moved)
    await cannotUndo(p)
  })

  test('the middle button starts no scrolling', async ({ page: p }) => {
    await startDrawing(p)
    const allowed = (button: number) =>
      viewport(p).evaluate(
        (element, button) =>
          element.dispatchEvent(
            new MouseEvent('mousedown', {
              bubbles: true,
              cancelable: true,
              button,
            }),
          ),
        button,
      )
    expect(await allowed(1)).toBe(false)
    expect(await allowed(0)).toBe(true)
  })

  test('a pan ends when the window loses focus or the viewport changes', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await viewport(p).focus()
    await p.keyboard.down('Space')
    const from = await middleOf(p)
    const interruptions: (() => Promise<unknown>)[] = [
      () => p.evaluate(() => window.dispatchEvent(new Event('blur'))),
      () => p.setViewportSize({ width: 1100, height: 700 }),
    ]
    for (const interrupt of interruptions) {
      await p.mouse.move(from.x, from.y)
      await p.mouse.down({ button: 'middle' })
      await p.mouse.move(from.x + 30, from.y)
      const [width, height] = await viewport(p).evaluate((v) => [
        v.clientWidth,
        v.clientHeight,
      ])
      await interrupt()
      await nextFrames(p)
      const resized = await viewport(p).evaluate(
        (v, [width, height]) =>
          v.clientWidth !== width || v.clientHeight !== height,
        [width, height],
      )
      const moved = await movedBy(p, () => p.mouse.move(from.x + 90, from.y))
      expect([moved.x, moved.y, resized]).toEqual([
        0,
        0,
        interrupt === interruptions[1],
      ])
      await p.mouse.up({ button: 'middle' })
    }
    // Space was forgotten too, so this draws.
    await drag(p, WAY)
    await p.keyboard.up('Space')
    await expect(title(p, 'Undo')).toBeEnabled()
  })

  test('Space, the middle button and view keys wait for the end of a stroke', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await viewport(p).focus()
    const before = await matrixOf(p)
    await drag(p, WAY, 'left', async () => {
      await p.keyboard.down('Space')
      await p.mouse.down({ button: 'middle' })
      await p.mouse.up({ button: 'middle' })
      for (const key of ['r', 'm', '0', '+', 'ArrowLeft'])
        await p.keyboard.press(key)
    })
    expect(await matrixOf(p)).toEqual(before)
    await title(p, 'Undo').click()
    await cannotUndo(p)
    // Space is still held, so the next press pans.
    await viewport(p).focus()
    expectWay(await movedBy(p, () => drag(p, WAY)))
    await p.keyboard.up('Space')
    await cannotUndo(p)
  })
})

test.describe('keys and focus', () => {
  // Not every browser focuses a button that is clicked.
  const focusButton = async (p: Page, name: string, by: 'click' | 'Tab') => {
    if (by === 'click') await title(p, name).click()
    await title(p, name).focus()
    if (by === 'Tab') {
      await p.keyboard.press('Tab')
      await p.keyboard.press('Shift+Tab')
    }
    await expect(title(p, name)).toBeFocused()
  }

  test('Space and Enter press a focused button', async ({ page: p }) => {
    await startDrawing(p)
    for (const by of ['click', 'Tab'] as const)
      for (const key of ['Space', 'Enter']) {
        await focusButton(p, 'Zoom in', by)
        const [before] = await matrixOf(p)
        await p.keyboard.press(key)
        await expect
          .poll(async () => (await matrixOf(p))[0] / before)
          .toBeCloseTo(1.25, 4)
        await button(p.locator('.status'), 'Fit canvas').click()
      }
  })

  test('Space held on a button and a drag on the canvas pans and does not press it', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await focusButton(p, 'Zoom in', 'click')
    const [before] = await matrixOf(p)
    await p.keyboard.down('Space')
    const moved = await movedBy(p, () => drag(p, WAY))
    await p.keyboard.up('Space')
    await nextFrames(p)
    expect((await matrixOf(p))[0]).toBe(before)
    expectWay(moved)
    await cannotUndo(p)
  })

  test('Space types in a text field', async ({ page: p }) => {
    await startDrawing(p)
    const name = p.getByLabel('Layer name')
    await name.fill('Sky')
    await name.press('End')
    await p.keyboard.press('Space')
    await p.keyboard.type('mr1')
    await expect(name).toHaveValue('Sky mr1')
    const before = await matrixOf(p)
    await p.keyboard.press('ArrowLeft')
    expect(await matrixOf(p)).toEqual(before)
  })

  test('arrow keys pan with the focus on the canvas, and stay with sliders, tabs, radio buttons and the inspector edge', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await newCanvas(p, 'Second')
    await isSaved(p)
    await viewport(p).focus()
    const { width, height } = await viewport(p).evaluate((v) => ({
      width: v.clientWidth,
      height: v.clientHeight,
    }))
    for (const [key, x, y] of [
      ['ArrowRight', -0.1, 0],
      ['ArrowLeft', 0.1, 0],
      ['ArrowDown', 0, -0.1],
      ['Shift+ArrowUp', 0, 0.5],
      ['Shift+ArrowRight', -0.5, 0],
    ] as const)
      expectWay(await movedBy(p, () => p.keyboard.press(key)), {
        x: x * width,
        y: y * height,
      })
    const before = await matrixOf(p)
    const size = p.locator('.context').getByRole('slider', { name: 'Size' })
    const value = await size.inputValue()
    await size.focus()
    await p.keyboard.press('ArrowRight')
    await expect(size).not.toHaveValue(value)
    const edge = p.getByRole('separator')
    const wide = await edge.getAttribute('aria-valuenow')
    await edge.focus()
    await p.keyboard.press('ArrowLeft')
    await expect(edge).not.toHaveAttribute('aria-valuenow', wide!)
    await viewport(p).evaluate((element) => {
      const field = document.createElement('fieldset')
      field.innerHTML =
        '<input type="radio" name="n" checked><input type="radio" name="n">'
      element.after(field)
    })
    await p.getByRole('radio').first().focus()
    await p.keyboard.press('ArrowRight')
    await expect(p.getByRole('radio').last()).toBeChecked()
    const zoom = (await matrixOf(p))[0]
    expect(zoom).toBe(before[0])
    await tab(p, 'Second').focus()
    await p.keyboard.press('ArrowLeft')
    await expect(tab(p, 'Untitled illustration')).toBeFocused()
    // The canvas moved only as far as the inspector became wider.
    expect(await matrixOf(p)).toEqual([
      ...before.slice(0, 4),
      expect.any(Number),
      before[5],
    ])
  })

  test('letters work on sliders and buttons, and combinations stay with the browser', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await p.locator('.context').getByRole('slider', { name: 'Size' }).focus()
    const before = await matrixOf(p)
    for (const key of ['Alt+r', 'Alt+m']) await p.keyboard.press(key)
    expect(await matrixOf(p)).toEqual(before)
    await p.keyboard.press('r')
    const turned = await matrixOf(p)
    expect(turned).not.toEqual(before)
    await focusButton(p, 'brush', 'click')
    await p.keyboard.press('Shift+R')
    expect((await matrixOf(p))[1]).toBeCloseTo(before[1], 9)
  })

  test('the canvas can be reached with Tab and shows its focus', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await title(p, 'All tools').focus()
    await p.keyboard.press('Tab')
    await expect(viewport(p)).toBeFocused()
    await expect(viewport(p)).toHaveAccessibleName(/canvas/i)
    const outline = () =>
      viewport(p).evaluate((element) => {
        const { outlineStyle, outlineWidth } = getComputedStyle(element)
        return outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2
      })
    expect(await outline()).toBe(true)
    // A press gives it the focus too.
    await title(p, 'brush').focus()
    const middle = await middleOf(p)
    await p.mouse.click(middle.x, middle.y)
    await expect(viewport(p)).toBeFocused()
  })

  test('choosing a tool keeps the focus on its button', async ({ page: p }) => {
    await startDrawing(p)
    for (const tool of ['hand', 'eraser']) {
      await title(p, tool).focus()
      await p.keyboard.press('Enter')
      await expect(title(p, tool)).toHaveAttribute('aria-pressed', 'true')
      await expect(title(p, tool)).toBeFocused()
    }
  })
})

type Touch = [
  type: 'down' | 'move' | 'up' | 'cancel' | 'lost',
  id: number,
  x: number,
  y: number,
]
// Sends touches, relative to the middle of the viewport.
async function touch(
  p: Page,
  events: Touch[],
  pointerType: 'touch' | 'pen' = 'touch',
) {
  const middle = await middleOf(p)
  await canvas(p).evaluate(
    (c, { events, middle, pointerType }) => {
      for (const [type, pointerId, x, y] of events) {
        const lost = type === 'lost'
        // The viewport captures pointers, so only it can lose them.
        const target = lost ? c.closest('.viewport')! : c
        target.dispatchEvent(
          new PointerEvent(lost ? 'lostpointercapture' : `pointer${type}`, {
            bubbles: true,
            pointerId,
            pointerType,
            button: 0,
            pressure: 0.5,
            clientX: middle.x + x,
            clientY: middle.y + y,
          }),
        )
      }
    },
    { events, middle, pointerType },
  )
}
const PINCH: Touch[] = [
  ['down', 1, -50, 0],
  ['down', 2, 50, 0],
  ['move', 2, 90, 20],
  ['move', 1, -70, -20],
]
// The middle of the fingers goes from 0, 0 to 10, 0, and their distance from 100.
const PINCH_FACTOR = Math.hypot(160, 40) / 100
const lift = (id: number): Touch => ['up', id, 0, 0]

async function expectPinched(p: Page, before: number[], under: Point) {
  const after = await matrixOf(p)
  const scale = ([a, b]: number[]) => Math.hypot(a, b)
  expect(scale(after) / scale(before)).toBeCloseTo(PINCH_FACTOR, 4)
  const middle = await middleOf(p)
  expect(
    gap(await placeOf(p, under), { x: middle.x + 10, y: middle.y }),
  ).toBeLessThan(0.1)
}
async function ignoreTouchDrawing(p: Page) {
  await menu(p, 'Preferences')
  await expect(
    p.getByText('Two fingers still zoom and move the canvas.'),
  ).toBeVisible()
  await p.getByLabel(/Ignore touch drawing/).check()
  await p.keyboard.press('Escape')
}
// Nothing was painted, and there is nothing to undo.
async function expectUntouched(p: Page) {
  expect(await paintedSince(p)).toBeNull()
  await cannotUndo(p)
}

test.describe('two fingers', () => {
  test.beforeEach(async ({ page: p }) => {
    await startDrawing(p)
    await rememberPixels(p)
  })

  test('zoom and move the canvas between them', async ({ page: p }) => {
    await p.keyboard.press('r')
    const under = await documentAt(p, await middleOf(p))
    const before = await matrixOf(p)
    await touch(p, PINCH)
    await expectPinched(p, before, under)
    await touch(p, [lift(1), lift(2)])
    await expectUntouched(p)
  })

  test('the remaining finger does nothing after a pinch', async ({
    page: p,
  }) => {
    for (const tool of ['brush', 'hand']) {
      await title(p, tool).click()
      await touch(p, [...PINCH, lift(1)])
      const after = await matrixOf(p)
      await touch(p, [
        ['move', 2, 200, 100],
        // Another finger beside it starts nothing either.
        ['down', 3, 0, 0],
        ['move', 3, -80, 30],
        lift(3),
        lift(2),
      ])
      expect(await matrixOf(p)).toEqual(after)
    }
    await expectUntouched(p)
    await title(p, 'brush').click()
    await touch(p, [['down', 4, 0, 0], ['move', 4, 40, 0], lift(4)])
    await expect(title(p, 'Undo')).toBeEnabled()
  })

  test('a third finger is ignored', async ({ page: p }) => {
    const under = await documentAt(p, await middleOf(p))
    const before = await matrixOf(p)
    await touch(p, [
      PINCH[0],
      PINCH[1],
      ['down', 3, 0, 150],
      ['move', 3, 60, -150],
      PINCH[2],
      lift(3),
      PINCH[3],
    ])
    await expectPinched(p, before, under)
    await touch(p, [lift(1), lift(2)])
    await expectUntouched(p)
  })

  test('a cancelled finger and lost capture end the gesture', async ({
    page: p,
  }) => {
    for (const end of ['cancel', 'lost'] as const) {
      await touch(p, [...PINCH, [end, 1, 0, 0]])
      const after = await matrixOf(p)
      await touch(p, [['move', 2, 150, 50], lift(2)])
      expect(await matrixOf(p)).toEqual(after)
    }
    await expectUntouched(p)
  })

  test('resizing the window ends the gesture', async ({ page: p }) => {
    await touch(p, PINCH)
    const [before] = await matrixOf(p)
    const width = () => viewport(p).evaluate((v) => v.clientWidth)
    const wide = await width()
    await p.setViewportSize({ width: 1090, height: 690 })
    await expect.poll(width).not.toBe(wide)
    await nextFrames(p)
    const after = await matrixOf(p)
    expect(after[0]).toBe(before)
    await touch(p, [
      ['move', 2, 150, 50],
      ['move', 1, -120, 0],
      lift(1),
      lift(2),
    ])
    expect(await matrixOf(p)).toEqual(after)
    await expectUntouched(p)
  })

  test('the wheel during a pinch continues from the new view', async ({
    page: p,
  }) => {
    await touch(p, PINCH)
    const middle = await middleOf(p)
    await wheel(p, { x: middle.x + 100, y: middle.y + 60 }, { deltaY: -100 })
    const zoomed = await matrixOf(p)
    const under = await documentAt(p, { x: middle.x + 10, y: middle.y })
    // Fingers that stay where they are change nothing.
    await touch(p, [['move', 2, 90, 20]])
    expect(await matrixOf(p)).toEqual(zoomed)
    await touch(p, [
      ['move', 2, 170, 40],
      ['move', 1, -150, -40],
    ])
    expect((await matrixOf(p))[0] / zoomed[0]).toBeCloseTo(2, 4)
    expect(
      gap(await placeOf(p, under), { x: middle.x + 10, y: middle.y }),
    ).toBeLessThan(0.1)
    await touch(p, [lift(1), lift(2)])
  })

  test('a stroke that a second finger ends is kept', async ({ page: p }) => {
    await touch(p, [
      ['down', 1, -50, 0],
      ['move', 1, -20, 0],
      ['down', 2, 60, 0],
    ])
    const before = await matrixOf(p)
    await touch(p, [['move', 2, 140, 0], lift(1), lift(2)])
    expect((await matrixOf(p))[0] / before[0]).toBeCloseTo(2, 4)
    await title(p, 'Undo').click()
    await cannotUndo(p)
  })
})

test('a pinch from a fitted 3 percent keeps to 5 once it was there', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 360, height: 640 })
  await openArtwork(p, { width: 40, height: 4096 })
  // Only a small window fits a canvas below the usual limit. It has no status bar.
  await p.setViewportSize({ width: 360, height: 307 })
  await nextFrames(p)
  await p.keyboard.press('0')
  const scale = async () => (await matrixOf(p))[0] * 100
  const fitted = await scale()
  expect(fitted).toBeCloseTo(3, 0)
  const spread = (to: number): Touch[] => [
    ['move', 1, -to / 2, 0],
    ['move', 2, to / 2, 0],
  ]
  await touch(p, [
    ['down', 1, -30, 0],
    ['down', 2, 30, 0],
    ...spread(66),
    ...spread(30),
  ])
  expect(await scale()).toBeCloseTo(fitted, 4)
  await touch(p, [...spread(240)])
  expect(await scale()).toBeGreaterThan(5)
  await touch(p, [...spread(24), lift(1), lift(2)])
  expect(await scale()).toBeCloseTo(5, 4)
})

test.describe('with touch drawing ignored', () => {
  test.beforeEach(async ({ page: p }) => {
    await startDrawing(p)
    await ignoreTouchDrawing(p)
    await rememberPixels(p)
  })
  const ONE: Touch[] = [
    ['down', 1, 0, 0],
    ['move', 1, 60, -25],
    ['up', 1, 60, -25],
  ]

  test('one finger never draws or picks', async ({ page: p }) => {
    const before = await matrixOf(p)
    for (const tool of ['brush', 'eraser', 'picker']) {
      await title(p, tool).click()
      await touch(p, ONE)
      await touch(p, [ONE[0], lift(1)])
      await expect(title(p, tool)).toHaveAttribute('aria-pressed', 'true')
    }
    expect(await matrixOf(p)).toEqual(before)
    await expectUntouched(p)
  })

  test('two fingers zoom and move', async ({ page: p }) => {
    for (const tool of ['brush', 'picker', 'hand']) {
      await title(p, tool).click()
      const under = await documentAt(p, await middleOf(p))
      const before = await matrixOf(p)
      await touch(p, PINCH)
      await expectPinched(p, before, under)
      await touch(p, [lift(1), lift(2)])
      await button(p.locator('.status'), 'Fit canvas').click()
    }
    await expectUntouched(p)
  })

  test('one finger pans with the hand tool and zooms with the Zoom tool as with the setting off', async ({
    page: p,
  }) => {
    await title(p, 'hand').click()
    expectWay(await movedBy(p, () => touch(p, ONE)), { x: 60, y: -25 })
    await title(p, 'zoom').click()
    const [before] = await matrixOf(p)
    await touch(p, [ONE[0], lift(1)])
    expect((await matrixOf(p))[0] / before).toBeCloseTo(1.25, 4)
    await expectUntouched(p)
  })

  test('the stylus draws and touches during its stroke do nothing', async ({
    page: p,
  }) => {
    // Fingers rest on the screen before the stylus comes, and move afterwards.
    await touch(p, [['down', 1, -150, 90]])
    const before = await matrixOf(p)
    await touch(
      p,
      [
        ['down', 9, 0, 0],
        ['move', 9, 30, 0],
      ],
      'pen',
    )
    await touch(p, [
      ['move', 1, -100, 40],
      ['down', 2, 120, 90],
      ['move', 2, 160, 120],
      lift(2),
      lift(1),
    ])
    await touch(p, [['move', 9, 60, 0], lift(9)], 'pen')
    expect(await matrixOf(p)).toEqual(before)
    await title(p, 'Undo').click()
    await cannotUndo(p)
  })
})

test('a stylus ends two-finger navigation, and the fingers do nothing until they are lifted', async ({
  page: p,
}) => {
  await startDrawing(p)
  await touch(p, PINCH)
  const before = await matrixOf(p)
  await touch(p, [['down', 9, 0, 0], ['move', 9, 40, 10], lift(9)], 'pen')
  await expect(title(p, 'Undo')).toBeEnabled()
  await touch(p, [['move', 1, -200, 0], ['move', 2, 200, 0], lift(1), lift(2)])
  expect(await matrixOf(p)).toEqual(before)
  await title(p, 'Undo').click()
  await cannotUndo(p)
})

const viewControls = (p: Page) =>
  p.getByRole('navigation', { name: 'View', exact: true })
const angleField = (p: Page) => p.getByRole('spinbutton', { name: 'Angle' })
// How a step of 1000 px to the right in the document looks on the screen, in degrees.
async function shownAngleOf(p: Page) {
  const [from, to] = await placesOf(p, [
    { x: 0, y: 0 },
    { x: 1000, y: 0 },
  ])
  return (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
}
const turnBetween = (before: number, after: number) =>
  ((((after - before) % 360) + 540) % 360) - 180

test.describe('view controls', () => {
  test('fit, actual size and reset', async ({ page: p }) => {
    await startDrawing(p)
    const controls = viewControls(p)
    const shown = await documentAt(p, await middleOf(p))
    await button(controls, 'Actual size').click()
    expect(await zoomText(p)).toBe('100%')
    const [from, to] = await placesOf(p, [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ])
    expect(gap(from, to)).toBeCloseTo(100, 1)
    expect(gap(await documentAt(p, await middleOf(p)), shown)).toBeLessThan(1)

    await panBy(p, 50, 60)
    await p.keyboard.press('r')
    await p.keyboard.press('m')
    await button(controls, 'Fit canvas').click()
    // The whole canvas is visible, 24 px from the nearest edge, and still turned.
    const box = (await viewport(p).boundingBox())!
    const corners = await placesOf(p, [
      { x: 0, y: 0 },
      { x: 1280, y: 0 },
      { x: 1280, y: 800 },
      { x: 0, y: 800 },
    ])
    const space = [
      Math.min(...corners.map(({ x }) => x)) - box.x,
      Math.min(...corners.map(({ y }) => y)) - box.y,
      box.x + box.width - Math.max(...corners.map(({ x }) => x)),
      box.y + box.height - Math.max(...corners.map(({ y }) => y)),
    ]
    expect(Math.min(...space)).toBeCloseTo(24, 0)
    expect(space[0]).toBeCloseTo(space[2], 0)
    expect(space[1]).toBeCloseTo(space[3], 0)
    expect((await matrixOf(p))[1]).not.toBe(0)

    await button(controls, 'Reset view').click()
    const [a, b, c, d] = await matrixOf(p)
    expect([a, b, c]).toEqual([d, 0, 0])
    // The same with keys, and at the percentage in the status bar.
    const fitted = await matrixOf(p)
    await p.keyboard.press('1')
    expect(await zoomText(p)).toBe('100%')
    await p.keyboard.press('0')
    expect(await matrixOf(p)).toEqual(fitted)
    await title(p, 'Actual size').and(p.locator('.status *')).click()
    expect(await zoomText(p)).toBe('100%')
  })

  test('fit goes below 5 percent, and from there only zooming in works', async ({
    page: p,
  }) => {
    await p.setViewportSize({ width: 700, height: 307 })
    await openArtwork(p, { width: 4096, height: 4096 })
    const scale = async () => (await matrixOf(p))[0] * 100
    const fitted = await scale()
    expect(fitted).toBeCloseTo(3, 0)
    const middle = await middleOf(p)
    for (const [zoomOut, zoomIn] of [
      [() => p.keyboard.press('-'), () => p.keyboard.press('+')],
      [
        () => wheel(p, middle, { deltaY: 50 }),
        () => wheel(p, middle, { deltaY: -50 }),
      ],
    ]) {
      await zoomOut()
      expect(await scale()).toBeCloseTo(fitted, 4)
      await zoomIn()
      const larger = await scale()
      expect(larger).toBeGreaterThan(fitted * 1.03)
      expect(larger).toBeLessThan(5)
      await p.keyboard.press('0')
      expect(await scale()).toBeCloseTo(fitted, 4)
    }
  })

  test('buttons and R turn in the shown direction, also when mirrored', async ({
    page: p,
  }) => {
    await startDrawing(p)
    const controls = viewControls(p)
    const start = await matrixOf(p)
    for (const mirror of [
      [],
      ['Mirror horizontally'],
      ['Mirror vertically'],
      ['Mirror horizontally'],
    ]) {
      for (const name of mirror) await button(controls, name).click()
      for (const [act, degrees] of [
        [() => button(controls, 'Rotate right').click(), 15],
        [() => button(controls, 'Rotate left').click(), -15],
        [() => p.keyboard.press('r'), 15],
        [() => p.keyboard.press('Shift+R'), -15],
      ] as const) {
        const before = await shownAngleOf(p)
        const middle = await documentAt(p, await middleOf(p))
        await act()
        expect(turnBetween(before, await shownAngleOf(p))).toBeCloseTo(
          degrees,
          1,
        )
        expect(
          gap(await documentAt(p, await middleOf(p)), middle),
        ).toBeLessThan(0.1)
      }
    }
    await button(controls, 'Mirror vertically').click()
    for (let i = 0; i < 24; i++) await p.keyboard.press('r')
    const end = await matrixOf(p)
    end.forEach((value, i) => expect(value).toBeCloseTo(start[i], 6))
  })

  test('M and Shift+M mirror the screen at 30 degrees', async ({ page: p }) => {
    await startDrawing(p)
    await panBy(p, 40, 25)
    await p.keyboard.press('r')
    await p.keyboard.press('r')
    const box = (await viewport(p).boundingBox())!
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const points = [
      { x: 0, y: 0 },
      { x: 900, y: 100 },
      { x: 300, y: 700 },
    ]
    const controls = viewControls(p)
    for (const [key, name, flip] of [
      ['m', 'Mirror horizontally', { x: -1, y: 1 }],
      ['Shift+M', 'Mirror vertically', { x: 1, y: -1 }],
    ] as const) {
      const start = await matrixOf(p)
      const before = await placesOf(p, points)
      await p.keyboard.press(key)
      await expect(button(controls, name)).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      const after = await placesOf(p, points)
      after.forEach((place, i) =>
        expect(
          gap(place, {
            x: middle.x + (before[i].x - middle.x) * flip.x,
            y: middle.y + (before[i].y - middle.y) * flip.y,
          }),
        ).toBeLessThan(0.05),
      )
      await button(controls, name).click()
      expect(await matrixOf(p)).toEqual(start)
    }
  })

  test('a typed angle outside the range is brought into it', async ({
    page: p,
  }) => {
    await startDrawing(p)
    const field = angleField(p)
    await expect(field).toHaveValue('0')
    for (const [typed, shown] of [
      ['30', '30'],
      ['270', '-90'],
      ['-180', '180'],
      ['725.25', '5.3'],
    ]) {
      await field.fill(typed)
      await field.press('Enter')
      await expect(field).toHaveValue(shown)
      const angle = Number(typed)
      expect(Math.abs(turnBetween(angle, await shownAngleOf(p)))).toBeLessThan(
        0.01,
      )
    }
    // Something that is no number changes nothing.
    const before = await matrixOf(p)
    await field.fill('')
    await field.press('Enter')
    await expect(field).toHaveValue('5.3')
    expect(await matrixOf(p)).toEqual(before)
    // In a mirrored view too, the field says what the screen shows.
    await button(viewControls(p), 'Mirror horizontally').click()
    await field.fill('40')
    await field.press('Enter')
    const [from, to] = await placesOf(p, [
      { x: 0, y: 0 },
      { x: 0, y: 1000 },
    ])
    const seen = (Math.atan2(from.x - to.x, to.y - from.y) * 180) / Math.PI
    expect(seen).toBeCloseTo(40, 1)
  })

  test('the status bar names a turned view and resets it without moving other controls', async ({
    page: p,
  }) => {
    for (const width of [1280, 360]) {
      await p.setViewportSize({ width, height: 760 })
      await startDrawing(p)
      const places = () =>
        p.locator('.status').evaluate((bar) =>
          [...bar.querySelectorAll(':scope > :not([title="Reset view"])')].map(
            (element) => {
              const { x, y, width } = element.getBoundingClientRect()
              return [x, y, width]
            },
          ),
        )
      const before = await places()
      const reset = p.locator('.status').getByTitle('Reset view')
      await expect(reset).toHaveCount(0)
      await p.keyboard.press('r')
      await expect(reset).toHaveAccessibleName('15° Reset view')
      await p.keyboard.press('m')
      await expect(reset).toHaveAccessibleName('-15° · mirrored Reset view')
      expect(await places()).toEqual(before)
      expect(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true)
      await reset.click()
      await expect(reset).toHaveCount(0)
      expect((await matrixOf(p))[1]).toBe(0)
      expect(await places()).toEqual(before)
    }
  })

  test('view controls are off during a stroke', async ({ page: p }) => {
    await startDrawing(p)
    const middle = await middleOf(p)
    await p.mouse.move(middle.x, middle.y)
    await p.mouse.down()
    await p.mouse.move(middle.x + 30, middle.y)
    const controls = viewControls(p).locator('button, input')
    const count = await controls.count()
    expect(count).toBe(8)
    for (let i = 0; i < count; i++) await expect(controls.nth(i)).toBeDisabled()
    await expect(button(p.locator('.status'), 'Fit canvas')).toBeDisabled()
    const before = await matrixOf(p)
    for (const key of ['r', 'm', '0', '1']) await p.keyboard.press(key)
    expect(await matrixOf(p)).toEqual(before)
    await p.mouse.up()
    for (let i = 0; i < count; i++) await expect(controls.nth(i)).toBeEnabled()
  })

  test('200 view changes leave artwork, steps, storage and export unchanged', async ({
    page: p,
  }) => {
    await p.addInitScript(() => {
      localStorage.setItem('inkspace:perf', '1')
      const counts = { encodes: 0, reads: 0, writes: 0 }
      Object.assign(window, { work: counts })
      const count = (
        target: object,
        name: string,
        counted: keyof typeof counts,
      ) => {
        const original = (target as Record<string, unknown>)[name] as (
          ...args: unknown[]
        ) => unknown
        Object.assign(target, {
          [name](this: unknown, ...args: unknown[]) {
            counts[counted]++
            return original.apply(this, args)
          },
        })
      }
      count(HTMLCanvasElement.prototype, 'toDataURL', 'encodes')
      count(HTMLCanvasElement.prototype, 'toBlob', 'encodes')
      count(CanvasRenderingContext2D.prototype, 'getImageData', 'reads')
      count(CanvasRenderingContext2D.prototype, 'drawImage', 'writes')
      count(IDBObjectStore.prototype, 'put', 'writes')
    })
    await startDrawing(p)
    await draw(p)
    await isSaved(p)
    const work = () =>
      p.evaluate(() => ({
        ...(window as unknown as { work: object }).work,
        composites: performance.getEntriesByName('inkspace:composite').length,
      }))
    const project = async () =>
      contentOf(
        await bytesOf(
          await downloadFrom(p, () => p.keyboard.press('Control+s')),
        ),
      )
    const image = async () => {
      await title(p, 'Export artwork').click()
      const file = await downloadFrom(p, () =>
        button(p, 'Download PNG').click(),
      )
      await p.keyboard.press('Escape')
      return bytesOf(file)
    }
    const stored = [await project(), await image()]
    const shown = await pixels(p)
    await nextFrames(p)

    const before = await work()
    const middle = await middleOf(p)
    await p.evaluate(({ x, y }) => {
      const press = (key: string, shiftKey = false) =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey }))
      const acts = [
        () => press('r'),
        () => press('m'),
        () => press('+'),
        () => press('ArrowLeft'),
        () => press('M', true),
        () => press('-'),
        () => press('ArrowDown', true),
        () => press('1'),
        () => press('R', true),
        () =>
          document.querySelector('.viewport')!.dispatchEvent(
            new WheelEvent('wheel', {
              bubbles: true,
              cancelable: true,
              deltaY: -40,
              clientX: x + 50,
              clientY: y - 20,
            }),
          ),
        () => press('0'),
      ]
      for (let i = 0; i < 200; i++) acts[i % acts.length]()
    }, middle)
    await nextFrames(p)
    expect(await work()).toEqual(before)
    await expect(status(p)).toHaveText('Saved locally')
    expect([await project(), await image()]).toEqual(stored)
    expect(await pixels(p)).toBe(shown)
    // The one step is still the stroke.
    await title(p, 'Undo').click()
    await expect(title(p, 'Undo')).toBeDisabled()
  })
})

const picture = (p: Page) => p.locator('.navigator-map')
// The outline as the browser draws it, in document pixels.
async function outlineOf(p: Page) {
  return p
    .locator('.navigator-map polygon')
    .last()
    .evaluate((polygon) =>
      [...(polygon as SVGPolygonElement).points].map(({ x, y }) => ({ x, y })),
    )
}
async function visibleCornersOf(p: Page) {
  const { x, y, width, height } = (await viewport(p).boundingBox())!
  return Promise.all(
    [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ].map((corner) => documentAt(p, corner)),
  )
}
async function expectOutline(p: Page) {
  const wanted = await visibleCornersOf(p)
  const outline = await outlineOf(p)
  outline.forEach((corner, i) =>
    // One document pixel is much less than one pixel of the small picture.
    expect(gap(corner, wanted[i])).toBeLessThan(0.5),
  )
}
// Where a point of the document is in the small picture.
async function inPicture(
  p: Page,
  { x, y }: Point,
  canvas = { x: 1280, y: 800 },
) {
  const box = (await p.getByAltText('Canvas preview').boundingBox())!
  return {
    x: box.x + (x / canvas.x) * box.width,
    y: box.y + (y / canvas.y) * box.height,
  }
}
const exactMiddle = async (p: Page) => {
  const { x, y, width, height } = (await viewport(p).boundingBox())!
  return documentAt(p, { x: x + width / 2, y: y + height / 2 })
}
// One pixel of the small picture stands for several of the document.
const NEAR = 5

test.describe('the navigator', () => {
  test('the outline has the corners of the viewport in every view', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await expectOutline(p)
    for (const keys of [['1'], ['r', 'r'], ['m'], ['+', '+'], ['Shift+M']]) {
      for (const key of keys) await p.keyboard.press(key)
      await panBy(p, 23, -31)
      await expectOutline(p)
    }
  })

  test('the outline is cut off at the edge of the picture', async ({
    page: p,
  }) => {
    await startDrawing(p)
    await p.keyboard.press('r')
    const [picture, drawing] = await p
      .locator('.navigator-map')
      .evaluate((map) =>
        ['img', 'svg'].map((name) => {
          const { x, y, width, height } = map
            .querySelector(name)!
            .getBoundingClientRect()
          return [x, y, width, height]
        }),
      )
    drawing.forEach((value, i) => expect(value).toBeCloseTo(picture[i], 1))
    await expect(p.locator('.navigator-map svg')).toHaveCSS(
      'overflow',
      /hidden|clip/,
    )
  })

  test('outline and canvas change in the same frame', async ({ page: p }) => {
    await startDrawing(p)
    const frames = await p.evaluate(async () => {
      const sheet = document.querySelector<HTMLElement>('.sheet')!
      const polygon = document.querySelector('.navigator-map polygon')!
      const seen: string[][] = []
      const frame = () => new Promise(requestAnimationFrame)
      for (const key of ['r', 'm', '+', 'r', '-', '1']) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key }))
        for (let i = 0; i < 3; i++) {
          await frame()
          seen.push([sheet.style.transform, polygon.getAttribute('points')!])
        }
      }
      return seen
    })
    // Whenever one of them is new, the other is too.
    for (let i = 1; i < frames.length; i++)
      expect(frames[i][0] === frames[i - 1][0]).toBe(
        frames[i][1] === frames[i - 1][1],
      )
    expect(new Set(frames.map(([matrix]) => matrix)).size).toBeGreaterThan(4)
  })

  test('selecting a point centres it, dragging moves the view, both stop at the edge', async ({
    page: p,
  }) => {
    await startDrawing(p)
    for (const keys of [
      ['+', '+', '+', '+', '+', '+'],
      ['r', 'r', 'm'],
    ]) {
      for (const key of keys) await p.keyboard.press(key)
      const corner = await inPicture(p, { x: 1200, y: 740 })
      await p.mouse.click(corner.x, corner.y)
      expect(gap(await exactMiddle(p), { x: 1200, y: 740 })).toBeLessThan(
        NEAR * 2,
      )

      // From the present middle, so the outline is taken hold of.
      const from = await inPicture(p, await exactMiddle(p))
      const to = await inPicture(p, { x: 500, y: 300 })
      await p.mouse.move(from.x, from.y)
      await p.mouse.down()
      await p.mouse.move(to.x, to.y, { steps: 4 })
      expect(gap(await exactMiddle(p), { x: 500, y: 300 })).toBeLessThan(
        NEAR * 2,
      )
      await p.mouse.move(to.x - 500, to.y - 500, { steps: 4 })
      expect(gap(await exactMiddle(p), { x: 0, y: 0 })).toBeLessThan(0.1)
      await p.mouse.up()
      await p.mouse.move(to.x, to.y)
      expect(gap(await exactMiddle(p), { x: 0, y: 0 })).toBeLessThan(0.1)
    }
    await cannotUndo(p)
  })

  test('pressing inside the outline does not jump', async ({ page: p }) => {
    await startDrawing(p)
    for (let i = 0; i < 6; i++) await p.keyboard.press('+')
    await p.keyboard.press('r')
    const middle = await exactMiddle(p)
    const before = await matrixOf(p)
    const inside = await inPicture(p, { x: middle.x + 90, y: middle.y + 40 })
    await p.mouse.move(inside.x, inside.y)
    await p.mouse.down()
    expect(await matrixOf(p)).toEqual(before)
    const there = await inPicture(p, { x: middle.x + 190, y: middle.y + 90 })
    await p.mouse.move(there.x, there.y)
    expect(
      gap(await exactMiddle(p), { x: middle.x + 100, y: middle.y + 50 }),
    ).toBeLessThan(NEAR * 2)
    // Held beside its middle, the view still reaches every edge.
    for (const [beyond, edge] of [
      [
        { x: 1436, y: 896 },
        { x: 1280, y: 800 },
      ],
      [
        { x: 700, y: 60 },
        { x: 0, y: 0 },
      ],
    ]) {
      await p.mouse.move(beyond.x, beyond.y, { steps: 3 })
      expect(gap(await exactMiddle(p), edge)).toBeLessThan(0.1)
    }
    await p.mouse.up()
  })

  test('arrow keys move the view', async ({ page: p }) => {
    await startDrawing(p)
    await p.keyboard.press('1')
    await picture(p).focus()
    const { width, height } = (await viewport(p).boundingBox())!
    for (const [key, x, y] of [
      ['ArrowRight', -0.1 * width, 0],
      ['ArrowUp', 0, 0.1 * height],
      ['Shift+ArrowLeft', 0.5 * width, 0],
      ['Shift+ArrowDown', 0, -0.5 * height],
    ] as const)
      expectWay(await movedBy(p, () => p.keyboard.press(key)), { x, y })
  })

  test('view changes make no preview, one stroke makes one', async ({
    page: p,
  }) => {
    await p.addInitScript(() => {
      const encoded: number[] = []
      Object.assign(window, { encoded })
      const { toDataURL } = HTMLCanvasElement.prototype
      HTMLCanvasElement.prototype.toDataURL = function (...args) {
        encoded.push(this.width)
        return toDataURL.apply(this, args)
      }
    })
    await startDrawing(p)
    const pictures = () =>
      p.evaluate(
        () =>
          (window as unknown as { encoded: number[] }).encoded.filter(
            (width) => width === 360,
          ).length,
      )
    await isSaved(p)
    const before = await pictures()
    const place = await inPicture(p, { x: 300, y: 200 })
    await p.mouse.move(place.x, place.y)
    await p.mouse.down()
    await p.mouse.move(place.x + 40, place.y + 20, { steps: 6 })
    await p.mouse.up()
    for (const key of ['r', 'm', '+', '0']) await p.keyboard.press(key)
    await nextFrames(p)
    expect(await pictures()).toBe(before)
    await title(p, 'brush').click()
    await draw(p)
    await isSaved(p)
    expect(await pictures()).toBe(before + 1)
  })

  test('the inspector passes axe', async ({ page: p }) => {
    await startDrawing(p)
    await p.keyboard.press('r')
    for (const colorScheme of ['light', 'dark'] as const) {
      await p.emulateMedia({ colorScheme })
      const { violations } = await new AxeBuilder({ page: p })
        .include('aside')
        .include('.status')
        .analyze()
      expect(violations).toEqual([])
    }
  })
})
