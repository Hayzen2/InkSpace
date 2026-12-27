// Needs a build with the Rust brush, such as the Docker stack. The normal suite has no
// WASM build, so tests/engine.spec.ts checks the Canvas 2D brush instead.
import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { storeProject, storedProjects } from '../test-support/project-database'

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const problems: string[] = []
  errors.set(page, problems)
  page.on('pageerror', (e) => problems.push(e.message))
  // Faults a test can switch on just before a stroke: `put` makes that many
  // `putImageData` calls throw, and `decode` makes PNG data URLs fail to load.
  await page.addInitScript(() => {
    const faults = { put: 0, decode: false }
    Object.assign(window, { faults })
    const put = CanvasRenderingContext2D.prototype.putImageData
    CanvasRenderingContext2D.prototype.putImageData = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      if (faults.put > 0) {
        faults.put--
        throw new Error('Injected write failure')
      }
      return (put as (...a: unknown[]) => void).apply(this, args)
    } as typeof put
    const src = Object.getOwnPropertyDescriptor(
      HTMLImageElement.prototype,
      'src',
    )!
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      configurable: true,
      get() {
        return src.get!.call(this)
      },
      set(this: HTMLImageElement, value: string) {
        if (faults.decode && value.startsWith('data:image/png')) {
          setTimeout(() => this.dispatchEvent(new Event('error')))
          return
        }
        src.set!.call(this, value)
      },
    })
  })
  await page.goto('/')
  await button(page, 'Start drawing').click()
  await expect(page.getByText('Saved locally')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.status')).toContainText('Rust / WASM')
})
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]))

const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
const title = (p: Page, t: string) => p.getByTitle(t, { exact: true })
const canvas = (p: Page) => p.locator('.viewport canvas')

async function draw(p: Page, from: number[], to: number[]) {
  const box = (await canvas(p).boundingBox())!
  await p.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], {
    steps: 8,
  })
  await p.mouse.up()
}

async function newCanvas(p: Page, name: string, width: number, height: number) {
  await title(p, 'New canvas').click()
  await p.getByLabel('Project name').fill(name)
  await p.getByLabel('Width', { exact: true }).fill(String(width))
  await p.getByLabel('Height', { exact: true }).fill(String(height))
  await button(p, 'Create canvas').click()
  await expect(canvas(p)).toHaveAttribute('width', String(width))
}

const arm = (p: Page, faults: { put?: number; decode?: boolean }) =>
  p.evaluate((f) => Object.assign(Reflect.get(window, 'faults'), f), faults)

// Copies the whole screen canvas into the page and returns its index.
async function snap(p: Page) {
  await p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
  return canvas(p).evaluate((c: HTMLCanvasElement) => {
    const w = window as unknown as { snaps?: Uint8ClampedArray[] }
    w.snaps ??= []
    w.snaps.push(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data)
    return w.snaps.length - 1
  })
}

const largestDifference = (p: Page, a: number, b: number) =>
  p.evaluate(
    ([a, b]) => {
      const s = (window as unknown as { snaps: Uint8ClampedArray[] }).snaps
      let max = 0
      for (let i = 0; i < s[a].length; i++)
        max = Math.max(max, Math.abs(s[a][i] - s[b][i]))
      return max
    },
    [a, b],
  )

// The stored local project, as raw bytes.
const stored = (p: Page) =>
  p.evaluate(
    () =>
      new Promise<number[][]>((resolve, reject) => {
        const request = indexedDB.open('inkspace-local')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const all = db.transaction('files').objectStore('files').getAll()
          all.onsuccess = () => {
            db.close()
            resolve(
              (all.result as { file: ArrayBuffer }[]).map((r) =>
                Array.from(new Uint8Array(r.file)),
              ),
            )
          }
          all.onerror = () => reject(all.error)
        }
      }),
  )

// Alpha values down the middle third of a column of the first layer, as
// saved in an exported project.
async function columnAlpha(p: Page, x: number) {
  await title(p, 'Export artwork').click()
  const download = p.waitForEvent('download')
  await button(p, 'Download .inkproj').click()
  const file = readFileSync(await (await download).path())
  await p.keyboard.press('Escape')
  const doc = JSON.parse(strFromU8(unzipSync(file)['project.json']))
  return p.evaluate(
    async ({ png, x }) => {
      const img = new Image()
      img.src = png
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const d = ctx.getImageData(x, 0, 1, c.height).data
      const covered: number[] = []
      for (let i = 3; i < d.length; i += 4) if (d[i]) covered.push(d[i])
      const third = Math.floor(covered.length / 3)
      return covered.slice(third, covered.length - third)
    },
    { png: doc.layers[0].png, x },
  )
}

test('a wide default-brush dab shows the brush grain inside it', async ({
  page: p,
}) => {
  await p.getByRole('slider', { name: /^Size/ }).fill('80')
  // One dab, not a drag: along a drag about six stamps overlap each pixel
  // and the alpha inside saturates at 255 with either brush. A single dab
  // stamps each pixel twice, so the brush grain stays visible.
  await canvas(p).click()
  await expect(p.getByText('Saved locally')).toBeVisible()
  const alpha = await columnAlpha(p, 640)
  expect(alpha.length).toBeGreaterThan(10)
  // Canvas 2D fills the inside of this dab with one alpha value.
  expect(new Set(alpha).size).toBeGreaterThan(1)
})

test('writes stay paused while integrity is suspect', async ({ page: p }) => {
  await draw(p, [0.3, 0.3], [0.6, 0.4])
  await expect(p.getByText('Saved locally')).toBeVisible()
  const before = await stored(p)
  await arm(p, { put: 1, decode: true })
  await draw(p, [0.3, 0.7], [0.6, 0.6])
  await expect(
    p.getByText(
      'The brush failed and the stroke could not be undone. Autosave is paused',
      { exact: false },
    ),
  ).toBeVisible()
  await expect(p.getByText('Autosave paused')).toBeVisible()
  await expect(p.locator('.status')).toContainText('Canvas 2D')
  // The stroke was cut short, not refused for a hidden or locked layer.
  await expect(p.getByText('Choose a visible, unlocked layer')).toHaveCount(0)
  await arm(p, { decode: false })
  // Longer than the autosave delay; nothing may be written meanwhile.
  await p.waitForTimeout(3000)
  expect(await stored(p)).toEqual(before)
  await expect(p.getByText('Autosave paused')).toBeVisible()
  await title(p, 'Export artwork').click()
  const download = p.waitForEvent('download')
  await button(p, 'Download PNG').click()
  expect((await download).suggestedFilename()).toMatch(/\.png$/)
})

test('closing a damaged document asks and writes nothing, also when it is not shown', async ({
  page: p,
}) => {
  await draw(p, [0.3, 0.3], [0.6, 0.4])
  await expect(p.getByText('Saved locally')).toBeVisible()
  await arm(p, { put: 1, decode: true })
  await draw(p, [0.3, 0.7], [0.6, 0.6])
  await expect(p.getByText('Autosave paused')).toBeVisible()
  await arm(p, { decode: false })
  const before = await storedProjects(p)

  const question = p.getByRole('dialog', {
    name: 'Changes to “Untitled illustration” are not saved',
  })
  const askAndStay = async () => {
    await title(p, 'Close Untitled illustration').click()
    await expect(question.getByRole('alert')).toContainText('may be damaged')
    await expect(button(p, 'Try again')).toHaveCount(0)
    await button(p, 'Keep drawing').click()
  }
  await askAndStay()
  expect(await storedProjects(p)).toEqual(before)

  // Another document is not affected, and the damaged one keeps its state.
  await newCanvas(p, 'Second', 400, 300)
  await draw(p, [0.3, 0.3], [0.6, 0.4])
  await expect(p.getByText('Saved locally')).toBeVisible()
  await askAndStay()
  await expect(canvas(p)).toHaveAttribute('width', '400')
  const after = await storedProjects(p)
  expect(after.filter((row) => row.id === before[0].id)).toEqual(before)
  await button(p, 'Untitled illustration').click()
  await expect(p.getByText('Autosave paused')).toBeVisible()
})

test('a document that was changed elsewhere and is damaged offers no copy', async ({
  page: p,
}) => {
  const [first] = await storedProjects(p)
  const { id, title: name } = first
  const elsewhere = { id, title: name, revision: 'elsewhere' }
  await storeProject(p, elsewhere, new Uint8Array(first.file))
  await draw(p, [0.3, 0.3], [0.6, 0.4])
  await expect(button(p, 'Changed in another tab')).toBeVisible({
    timeout: 10000,
  })
  await arm(p, { put: 1, decode: true })
  await draw(p, [0.3, 0.7], [0.6, 0.6])
  await arm(p, { decode: false })
  await button(p, 'Autosave paused').click()
  const conflict = p.getByRole('dialog', { name: 'Changed in another tab' })
  await expect(conflict).toContainText('cannot be saved as a copy')
  await expect(button(p, 'Save as a copy')).toHaveCount(0)
  await expect(button(p, 'Open the newer version')).toBeVisible()
  const download = p.waitForEvent('download')
  await button(p, 'Download project').click()
  expect((await download).suggestedFilename()).toMatch(/\.inkproj$/)
  expect((await storedProjects(p))[0].revision).toBe('elsewhere')
})

test('a failed brush write is undone when the restore succeeds', async ({
  page: p,
}) => {
  await draw(p, [0.3, 0.3], [0.6, 0.4])
  await expect(p.getByText('Saved locally')).toBeVisible()
  const before = await snap(p)
  await arm(p, { put: 1 })
  await draw(p, [0.3, 0.7], [0.6, 0.6])
  await expect(
    p.getByText('The brush failed and the stroke was undone.'),
  ).toBeVisible()
  await expect(p.locator('.status')).toContainText('Canvas 2D')
  // The stroke was cut short, not refused for a hidden or locked layer.
  await expect(p.getByText('Choose a visible, unlocked layer')).toHaveCount(0)
  // The layer went through a PNG round trip, which can move translucent
  // values by a level or two.
  expect(await largestDifference(p, before, await snap(p))).toBeLessThanOrEqual(
    2,
  )
  // Drawing goes on with Canvas 2D.
  await draw(p, [0.3, 0.7], [0.6, 0.6])
  expect(await largestDifference(p, before, await snap(p))).toBeGreaterThan(100)
})

test('strokes in two documents of different size stay in their own', async ({
  page: p,
}) => {
  await draw(p, [0.3, 0.3], [0.6, 0.4])
  const first = await snap(p)
  await newCanvas(p, 'Second', 500, 700)
  await expect(p.locator('.status')).toContainText('Rust / WASM')
  const blank = await snap(p)
  await draw(p, [0.2, 0.2], [0.8, 0.8])
  const second = await snap(p)
  expect(await largestDifference(p, blank, second)).toBeGreaterThan(100)
  await button(p, 'Untitled illustration').click()
  await expect(canvas(p)).toHaveAttribute('width', '1280')
  expect(await largestDifference(p, first, await snap(p))).toBe(0)
  await draw(p, [0.3, 0.7], [0.6, 0.6])
  expect(await largestDifference(p, first, await snap(p))).toBeGreaterThan(100)
  await button(p, 'Second').click()
  await expect(canvas(p)).toHaveAttribute('width', '500')
  expect(await largestDifference(p, second, await snap(p))).toBe(0)
  await title(p, 'Undo').click()
  await expect(title(p, 'Undo')).toBeDisabled()
  expect(await largestDifference(p, blank, await snap(p))).toBe(0)
})
