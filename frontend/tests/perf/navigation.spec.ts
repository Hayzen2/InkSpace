// Measures moving the view and changing the canvas size through the interface, so the
// same file can measure an earlier build. It checks only that each workload ran.
// PLAYWRIGHT_BASE_URL selects the build; summarize.mjs compares the results.
import { expect, test, type Page } from '@playwright/test'
import {
  button,
  dialog,
  isSaved,
  menu,
  title,
} from '../test-support/studio-actions'
import { verdict } from './verdict.mjs'
import {
  counters,
  docBytes,
  guardHost,
  importWorkload,
  openStudio,
  record,
  type Mode,
  type Workload,
} from './workloads'

type Size = { width: number; height: number }

const document = (width: number, height: number, layers: number): Workload => ({
  width,
  height,
  layers,
  fillBelow: true,
})
const WORKLOADS = {
  W1: document(1280, 800, 1),
  W2: document(2560, 1440, 4),
  WA: document(2480, 3508, 5),
  WM: document(3508, 2480, 4),
  WG: document(2048, 2048, 4),
  WL: document(4096, 4096, 4),
  WX: document(4096, 4096, 7),
}
const TARGETS: Record<keyof typeof WORKLOADS, Size[]> = {
  W1: [
    { width: 1024, height: 640 },
    { width: 1600, height: 1000 },
  ],
  W2: [
    { width: 2048, height: 1152 },
    { width: 3200, height: 1800 },
  ],
  WA: [
    { width: 1984, height: 2806 },
    { width: 2896, height: 4096 },
  ],
  WM: [{ width: 2480, height: 3508 }],
  WG: [{ width: 4096, height: 4096 }],
  WL: [{ width: 3276, height: 3276 }],
  WX: [{ width: 3276, height: 3276 }],
}
const NAVIGATED = ['W1', 'W2', 'WA'] as const
const layerBytes = ({ width, height }: Size) => width * height * 4

// The document is saved, its pictures are made and nothing is waiting, so what follows
// is only the work that is measured.
async function openQuietly(page: Page, workload: Workload) {
  await openStudio(page)
  await importWorkload(page, workload)
  await expect(page.getByAltText('Canvas preview')).toBeVisible()
  await menu(page, 'Preferences')
  await page.getByLabel('Autosave locally').uncheck()
  await page.keyboard.press('Escape')
  await isSaved(page)
  await button(page, 'Close inspector').click()
  await expect(page.getByLabel('Inspector', { exact: true })).toHaveCount(0)
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let quietSince = performance.now()
        let last = quietSince
        const check = (now: number) => {
          if (now - last > 34) quietSince = now
          last = now
          if (now - quietSince > 500) done()
          else requestAnimationFrame(check)
        }
        requestAnimationFrame(check)
      }),
  )
}

type Input = 'pan' | 'wheel'
const STEPS = 300

// One event for each frame along a fixed path. The first pass is not measured.
function navigate(page: Page, input: Input) {
  return page.evaluate(
    async ({ input, steps }) => {
      const counts = (
        window as unknown as { perfCounts: Record<string, number> }
      ).perfCounts
      const frame = () => new Promise<number>((r) => requestAnimationFrame(r))
      const box = window.document
        .querySelector('.viewport')!
        .getBoundingClientRect()
      const centre = {
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      }
      const at = (step: number) => {
        const angle = (step / steps) * Math.PI * 2
        return {
          clientX: centre.x + 160 * Math.sin(angle * 3),
          clientY: centre.y + 120 * Math.sin(angle * 2),
        }
      }
      const send = (type: string, step: number) => {
        const target = window.document.querySelector('.viewport canvas')!
        const pointer = {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: type === 'pointermove' ? -1 : 0,
          buttons: type === 'pointerup' ? 0 : 1,
          ...at(step),
        }
        target.dispatchEvent(new PointerEvent(type, pointer))
      }
      const sendWheel = (step: number) =>
        window.document.querySelector('.viewport canvas')!.dispatchEvent(
          new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            // Ten steps in, ten steps out.
            deltaY: Math.floor(step / 10) % 2 ? 10 : -10,
            clientX: centre.x + 80,
            clientY: centre.y + 40,
          }),
        )
      async function pass() {
        const frames: number[] = []
        if (input === 'pan') send('pointerdown', 0)
        for (let step = 1; step <= steps; step++) {
          frames.push(await frame())
          if (input === 'pan') send('pointermove', step)
          else sendWheel(step)
        }
        frames.push(await frame())
        if (input === 'pan') send('pointerup', steps)
        return frames
      }
      const viewOf = () => {
        const canvas = window.document.querySelector('.viewport canvas')!
        const { x, y, width } = canvas.getBoundingClientRect()
        return { x, y, width }
      }
      await pass()
      const start = { ...counts }
      const before = viewOf()
      // Halfway, the canvas must be elsewhere: the input has reached the app.
      let moved = false
      const watch = setInterval(() => {
        const now = viewOf()
        moved ||= now.x !== before.x || now.width !== before.width
      }, 50)
      const frames = await pass()
      clearInterval(watch)
      return {
        moved,
        intervals: frames.slice(1).map((time, i) => time - frames[i]),
        ...Object.fromEntries(
          Object.entries(counts).map(([name, n]) => [name, n - start[name]]),
        ),
      }
    },
    { input, steps: STEPS },
  ) as Promise<{
    moved: boolean
    intervals: number[]
    compositedPixels: number
    encodes: number
    pixelReads: number
    writes: number
  }>
}

// From pressing the button to the first frame after the page shows the result. The
// button is found by its title, or is the main one of the open dialog.
function timeUntil(
  page: Page,
  press: string,
  shows: { size?: Size; disabled?: string },
) {
  return page.evaluate(
    async ({ press, shows }) => {
      const frame = () => new Promise<number>((r) => requestAnimationFrame(r))
      const isShown = () => {
        const canvas =
          window.document.querySelector<HTMLCanvasElement>('.viewport canvas')
        const { size, disabled } = shows
        if (size)
          return canvas?.width === size.width && canvas.height === size.height
        return window.document.querySelector<HTMLButtonElement>(disabled!)!
          .disabled
      }
      await frame()
      const start = performance.now()
      let last = start
      let longest = 0
      window.document.querySelector<HTMLElement>(press)!.click()
      for (;;) {
        await frame()
        const now = performance.now()
        longest = Math.max(longest, now - last)
        last = now
        if (isShown()) break
        if (now - start > 60000) throw new Error('The result is not shown')
      }
      await frame()
      const end = performance.now()
      return {
        operationMs: end - start,
        longestGapMs: Math.max(longest, end - last),
      }
    },
    { press, shows },
  )
}

// The encoding of the next save, which blocks the page on its own.
async function timeEncoding(page: Page) {
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toDataURL
    const spent = { encodeMs: 0 }
    Object.assign(window, { encoding: spent })
    HTMLCanvasElement.prototype.toDataURL = function (
      this: HTMLCanvasElement,
      ...a
    ) {
      const start = performance.now()
      try {
        return encode.apply(this, a)
      } finally {
        spent.encodeMs += performance.now() - start
      }
    }
  })
  await menu(page, 'Save locally')
  await isSaved(page)
  return page.evaluate(
    () => (window as unknown as { encoding: { encodeMs: number } }).encoding,
  )
}

test('slow frames are judged with an allowance', () => {
  expect(verdict('framesOver33', 3, 0, 0.1)).toBe('within noise')
  expect(verdict('framesOver33', 4, 0, 0.1)).toBe('worse beyond noise')
  expect(verdict('framesOver33', 110, 100, 0.1)).toBe('within noise')
  expect(verdict('frameP95', 1, 0, 0.1)).toBe('worse beyond noise')
})

test.describe('moving the view', () => {
  for (const name of NAVIGATED)
    for (const mode of ['timing', 'counting'] as Mode[])
      test(`${name} ${mode}`, async ({ page, browserName }) => {
        test.setTimeout(5 * 60000)
        const workload = WORKLOADS[name]
        const bytes = docBytes(workload) + 2 * layerBytes(workload)
        guardHost(`${name}-navigation-${mode}`, browserName, bytes)
        await counters(page, mode)
        await openQuietly(page, workload)
        for (const input of ['wheel', 'pan'] as const) {
          if (input === 'pan') await title(page, 'hand').click()
          await button(page, 'Fit canvas').click()
          const result = await navigate(page, input)
          expect(result.moved).toBe(true)
          expect(result.intervals).toHaveLength(STEPS)
          const id = `${name}-${input === 'pan' ? 'V1' : 'V2'}`
          record(`${id}-${mode}`, browserName, {
            workload: { name: id, ...workload },
            mode,
            flag: 'off',
            ...result,
          })
          if (mode === 'counting') {
            const { compositedPixels, encodes, writes } = result
            expect({ compositedPixels, encodes, writes }).toEqual({
              compositedPixels: 0,
              encodes: 0,
              writes: 0,
            })
          }
        }
      })
})

test.describe('changing the canvas size', () => {
  for (const [name, workload] of Object.entries(WORKLOADS))
    for (const size of TARGETS[name as keyof typeof WORKLOADS]) {
      const id = `${name}-B1-${size.width}x${size.height}`
      test(id, async ({ page, browserName }) => {
        test.setTimeout(5 * 60000)
        // The old and the new canvas exist side by side, with one layer to spare each.
        const bytes =
          docBytes(workload) +
          docBytes({ ...workload, ...size }) +
          layerBytes(workload) +
          layerBytes(size)
        guardHost(id, browserName, bytes)
        await counters(page, 'timing')
        await openQuietly(page, workload)
        await menu(page, 'Resize canvas')
        const form = dialog(page, 'Resize canvas')
        await form.getByLabel('Width (px)').fill(String(size.width))
        await form.getByLabel('Height (px)').fill(String(size.height))
        // An earlier build has no choice: it always keeps the artwork at the top left.
        const anchor = form.getByRole('radio', { name: 'Top left' })
        if (await anchor.count()) await anchor.check()
        const change = await timeUntil(page, 'dialog button.primary', { size })
        const next = await timeEncoding(page)
        record(id, browserName, {
          workload: { name: id, ...workload },
          mode: 'timing',
          flag: 'off',
          ...change,
          ...next,
        })
      })
    }
})

test.describe('undoing a stroke', () => {
  for (const name of NAVIGATED)
    test(`${name}-stroke-undo`, async ({ page, browserName }) => {
      test.setTimeout(5 * 60000)
      const id = `${name}-stroke-undo`
      const workload = WORKLOADS[name]
      const bytes = docBytes(workload) + 2 * layerBytes(workload)
      guardHost(id, browserName, bytes)
      await counters(page, 'timing')
      await openQuietly(page, workload)
      const box = (await page.locator('.viewport').boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2)
      await page.mouse.up()
      await expect(title(page, 'Undo')).toBeEnabled()
      record(id, browserName, {
        workload: { name: id, ...workload },
        mode: 'timing',
        flag: 'off',
        ...(await timeUntil(page, 'button[title=Undo]', {
          disabled: 'button[title=Undo]',
        })),
      })
    })
})
