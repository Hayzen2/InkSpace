// The memory of one change of the canvas size, and whether cropping and undoing it many
// times gives all memory back. Canvas bytes are counted in the page, from the canvases that exist, and not taken from the app.
import { expect, test, type Page } from '@playwright/test'
import { button, dialog, menu, title } from '../test-support/studio-actions'
import {
  askForSize,
  changeBytes,
  docBytes,
  guardHost,
  importWorkload,
  isBounded,
  openQuietly,
  openStudio,
  processMemoryReader,
  record,
  TARGETS,
  watchProcessMemory,
  WORKLOADS,
  type ProcessBytes,
} from './workloads'

const LARGE = { width: 2560, height: 1440, layers: 4, fillBelow: true }
const SMALL = { width: 2048, height: 1152 }
const bytesOf = ({ width, height }: { width: number; height: number }) =>
  width * height * 4

type Canvases = { bytes(): number; highest: number }

function countCanvases(page: Page) {
  return page.addInitScript(() => {
    const canvases = new Set<HTMLCanvasElement>()
    const total = () => {
      let bytes = 0
      for (const canvas of canvases) {
        bytes += canvas.width * canvas.height * 4
        if (!canvas.width) canvases.delete(canvas)
      }
      return bytes
    }
    const counted = { bytes: total, highest: 0 }
    Object.assign(window, { canvases: counted })
    const { prototype } = HTMLCanvasElement
    for (const side of ['width', 'height'] as const) {
      const { get, set } = Object.getOwnPropertyDescriptor(prototype, side)!
      Object.defineProperty(prototype, side, {
        configurable: true,
        get,
        set(this: HTMLCanvasElement, value: number) {
          set!.call(this, value)
          canvases.add(this)
          counted.highest = Math.max(counted.highest, total())
        },
      })
    }
  })
}
const canvasesOf = (page: Page) =>
  page.evaluate(() => {
    const { canvases } = window as unknown as { canvases: Canvases }
    const { highest } = canvases
    canvases.highest = 0
    return { bytes: canvases.bytes(), highest }
  })

async function press(
  page: Page,
  name: 'Undo' | 'Redo',
  size: { width: number },
) {
  await title(page, name).click()
  await expect(page.locator('.viewport canvas')).toHaveAttribute(
    'width',
    String(size.width),
  )
}

test('memory over 50 rounds', async ({ page, browserName }) => {
  test.setTimeout(20 * 60000)
  const id = 'bounds-memory'
  guardHost(id, browserName, 3 * docBytes(LARGE))
  await countCanvases(page)
  await openStudio(page)
  await importWorkload(page, LARGE)
  await menu(page, 'Preferences')
  await page.getByLabel('Autosave locally').uncheck()
  await page.keyboard.press('Escape')
  await button(page, 'Close inspector').click()
  const memory = processMemoryReader()
  try {
    const settled = async () => {
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => setTimeout(done, 100)),
          ),
      )
      return memory.read()
    }
    const before = await settled()
    const opened = (await canvasesOf(page)).bytes
    await menu(page, 'Resize canvas')
    const form = dialog(page, 'Resize canvas')
    await form.getByLabel('Width (px)').fill(String(SMALL.width))
    await form.getByLabel('Height (px)').fill(String(SMALL.height))
    await button(form, 'Resize canvas').click()
    await expect(form).toHaveCount(0)
    const cropped = await canvasesOf(page)
    const rounds: {
      full: number
      small: number
      highest: number
      process: ProcessBytes | null
    }[] = []
    const run = async (count: number) => {
      while (rounds.length < count) {
        await press(page, 'Undo', LARGE)
        const full = await canvasesOf(page)
        await press(page, 'Redo', SMALL)
        const small = await canvasesOf(page)
        rounds.push({
          full: full.bytes,
          small: small.bytes,
          highest: Math.max(full.highest, small.highest),
          process: await settled(),
        })
      }
    }
    const levels = () => rounds.map(({ process }) => process?.private ?? 0)
    // Beside what is in use after the crop: all layers and the display, new and large.
    const added = (LARGE.layers + 1) * bytesOf(LARGE)
    await run(50)
    if (!isBounded(levels(), cropped.bytes + added)) await run(200)
    const bounded = isBounded(levels(), cropped.bytes + added)
    record(id, browserName, {
      opened,
      cropped,
      calculatedHighest: cropped.bytes + added,
      rounds,
      before,
      bounded,
    })
    expect(new Set(rounds.map(({ full }) => full))).toEqual(new Set([opened]))
    expect(new Set(rounds.map(({ small }) => small))).toEqual(
      new Set([cropped.bytes]),
    )
    expect(Math.max(...rounds.map(({ highest }) => highest))).toBe(
      cropped.bytes + added,
    )
    expect(bounded).toBe(true)
  } finally {
    memory.close()
  }
})

// The process memory is sampled, so a short peak can be higher than what is recorded.
test.describe('memory of one change', () => {
  for (const [name, workload] of Object.entries(WORKLOADS))
    for (const size of TARGETS[name as keyof typeof WORKLOADS]) {
      const id = `${name}-B1-${size.width}x${size.height}-memory`
      test(id, async ({ page, browserName }) => {
        test.setTimeout(5 * 60000)
        guardHost(id, browserName, changeBytes(workload, size))
        await countCanvases(page)
        await openQuietly(page, workload)
        await askForSize(page, size)
        const memory = await watchProcessMemory()
        const aSecond = () =>
          page.evaluate(() => new Promise<void>((r) => setTimeout(r, 1000)))
        try {
          await aSecond()
          const before = memory.stop()
          const opened = await canvasesOf(page)
          await page.locator('dialog button.primary').click()
          await expect(page.locator('.viewport canvas')).toHaveAttribute(
            'width',
            String(size.width),
          )
          const changed = await canvasesOf(page)
          await aSecond()
          const during = memory.stop()
          await aSecond()
          const after = memory.stop()
          record(id, browserName, {
            workload: { name: id, ...workload },
            canvasBytes: {
              before: opened.bytes,
              highest: changed.highest,
              after: changed.bytes,
            },
            processBytes: { before, during, after },
          })
        } finally {
          memory.close()
        }
      })
    }
})
