// Editor wiring around the drawing engine: open requests, autosave order,
// memory limits and engine start failure. Unit tests cover the logic; these
// check that the Vue editor uses it as intended in real browsers.
import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

type Row = {
  id: string
  title: string
  updatedAt: number
  file: number[]
  preview?: string
}
type Doc = {
  id: string
  title: string
  width: number
  height: number
  layers: { id: string; name: string; png: string }[]
}

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const problems: string[] = []
  errors.set(page, problems)
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
  // Lets a test hold back the next local saves. Saving reads the packed
  // project with `arrayBuffer()` just before the IndexedDB transaction, so
  // a delay there delays the write without breaking the transaction.
  await page.addInitScript(() => {
    const w = window as unknown as { zipDelays: number[] }
    w.zipDelays = []
    const original = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function (this: Blob) {
      const ms = this.type === 'application/zip' ? w.zipDelays.shift() : 0
      if (ms) await new Promise((resolve) => setTimeout(resolve, ms))
      return original.call(this)
    }
  })
})
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]))

const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
const title = (p: Page, t: string) => p.getByTitle(t, { exact: true })
const canvas = (p: Page) => p.locator('.viewport canvas')
const saved = (p: Page) =>
  expect(p.getByText('Saved locally')).toBeVisible({ timeout: 15000 })

async function open(p: Page) {
  await p.goto('/')
  // Only checks that the app has loaded; the sample list can take a few
  // seconds while several browsers share the machine.
  await expect(p.getByText('Red Fuji')).toBeVisible({ timeout: 15000 })
}

async function start(p: Page) {
  await button(p, 'Start drawing').click()
  await saved(p)
}

async function newCanvas(p: Page, name: string) {
  await title(p, 'New canvas').click()
  await p.getByLabel('Project name').fill(name)
  await button(p, 'Create canvas').click()
  await expect(tab(p, name)).toHaveAttribute('aria-pressed', 'true')
  await saved(p)
}

const tab = (p: Page, name: string) =>
  p
    .getByRole('navigation', { name: 'Open documents' })
    .getByRole('button', { name, exact: true })

const holdSaves = (p: Page, ...ms: number[]) =>
  p.evaluate(
    (d) => (window as unknown as { zipDelays: number[] }).zipDelays.push(...d),
    ms,
  )

// Draws a short stroke between two points given as fractions of the canvas.
async function draw(p: Page, from = [0.3, 0.3], to = [0.6, 0.5], hold = 0) {
  const box = (await canvas(p).boundingBox())!
  await p.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], {
    steps: 8,
  })
  if (hold) await p.waitForTimeout(hold)
  await p.mouse.up()
}

// Number of non-white pixels on the screen canvas: zero for an untouched
// white document.
const inked = (p: Page) =>
  canvas(p).evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4)
      if (d[i] < 250 || d[i + 1] < 250 || d[i + 2] < 250) n++
    return n
  })

async function rows(p: Page): Promise<Row[]> {
  return p.evaluate(
    () =>
      new Promise<Row[]>((resolve, reject) => {
        const request = indexedDB.open('inkspace-local')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const all = db
            .transaction('projects')
            .objectStore('projects')
            .getAll()
          all.onsuccess = () => {
            const out = (
              all.result as (Omit<Row, 'file'> & { file: ArrayBuffer })[]
            ).map((r) => ({
              ...r,
              file: Array.from(new Uint8Array(r.file)),
            }))
            db.close()
            resolve(out.sort((a, b) => a.id.localeCompare(b.id)))
          }
          all.onerror = () => reject(all.error)
        }
      }),
  )
}

const unpack = (bytes: Uint8Array | number[]): Doc =>
  JSON.parse(strFromU8(unzipSync(new Uint8Array(bytes))['project.json']))

function pack(doc: object) {
  return Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(doc)) }))
}

async function currentId(p: Page) {
  const pressed = p
    .getByRole('navigation', { name: 'Open documents' })
    .locator('button[aria-pressed="true"]')
  return (await pressed.getAttribute('title'))!
}

// The open document as the editor would export it.
async function exported(p: Page): Promise<Doc> {
  await title(p, 'Studio menu').click()
  await button(p, 'Export artwork').click()
  const download = p.waitForEvent('download')
  await button(p, 'Download .inkproj').click()
  const file = await (await download).path()
  return unpack(readFileSync(file))
}

async function importFile(p: Page, name: string, data: Buffer) {
  await title(p, 'Studio menu').click()
  await button(p, 'Import project').click()
  await p
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'application/zip', buffer: data })
}

function project(width: number, height: number, layers: number, png = '') {
  return {
    version: 1,
    id: crypto.randomUUID(),
    title: 'Imported',
    width,
    height,
    background: '#ffffff',
    layers: Array.from({ length: layers }, (_, i) => ({
      id: crypto.randomUUID(),
      name: `Layer ${i + 1}`,
      visible: true,
      opacity: 1,
      png,
    })),
  }
}

test.describe('autosave order', () => {
  test('an older save finishing after a newer one leaves the newer snapshot stored', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    await holdSaves(p, 2500)
    await draw(p)
    await expect(p.getByText('Saving…')).toBeVisible({ timeout: 5000 })
    await draw(p, [0.2, 0.7], [0.7, 0.8])
    await saved(p)
    const id = await currentId(p)
    await expect
      .poll(async () => {
        const row = (await rows(p)).find((r) => r.title === id)!
        return unpack(row.file).layers.map((l) => l.png)
      })
      .toEqual((await exported(p)).layers.map((l) => l.png))
  })

  test('choosing the open project while another one loads keeps it, with its pending stroke', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    const first = await currentId(p)
    await newCanvas(p, 'Second')
    await tab(p, first).click()
    await saved(p)
    await holdSaves(p, 2500)
    await draw(p, [0.4, 0.4], [0.5, 0.45])
    await expect(p.getByText('Saving…')).toBeVisible({ timeout: 5000 })
    await tab(p, 'Second').click()
    await tab(p, first).click()
    await expect(tab(p, first)).toHaveAttribute('aria-pressed', 'true')
    await saved(p)
    expect(await inked(p)).toBeGreaterThan(0)
  })

  test('rapid switching between three projects opens the last one clicked', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    const first = await currentId(p)
    await newCanvas(p, 'Second')
    await newCanvas(p, 'Third')
    // The pre-switch save of the third project is held back, so both
    // clicks happen while the first request is still saving.
    await draw(p)
    await holdSaves(p, 1500)
    await tab(p, first).click()
    await tab(p, 'Second').click()
    await expect(tab(p, 'Second')).toHaveAttribute('aria-pressed', 'true')
    await saved(p)
    await p.waitForTimeout(2000)
    await expect(tab(p, 'Second')).toHaveAttribute('aria-pressed', 'true')
    expect(await inked(p)).toBe(0)
    // The held save of the third project still landed.
    const third = (await rows(p)).find((r) => r.title === 'Third')!
    expect(unpack(third.file).layers[0].png).not.toBe('')
  })

  test('renaming the open project while a save is in flight stores the new title', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    await holdSaves(p, 2000)
    await draw(p)
    await expect(p.getByText('Saving…')).toBeVisible({ timeout: 5000 })
    await title(p, 'Studio menu').click()
    const field = p.getByLabel('Document title')
    await field.fill('Renamed study')
    await field.press('Enter')
    await p.keyboard.press('Escape')
    await expect(tab(p, 'Renamed study')).toBeVisible()
    await saved(p)
    await expect
      .poll(async () => (await rows(p)).map((r) => r.title))
      .toContain('Renamed study')
    const row = (await rows(p)).find((r) => r.title === 'Renamed study')!
    expect(unpack(row.file).title).toBe('Renamed study')
  })

  test('autosave due during a stroke waits for the stroke to end', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    // Adding a layer schedules an autosave 1.2 s later, while the stroke
    // below is still held down.
    await title(p, 'Add layer').click()
    await draw(p, [0.3, 0.3], [0.6, 0.5], 1800)
    await saved(p)
    await expect(p.getByText('Save failed')).toHaveCount(0)
    const id = await currentId(p)
    const row = (await rows(p)).find((r) => r.title === id)!
    expect(unpack(row.file).layers).toHaveLength(2)
  })

  test('selecting a layer updates the panel immediately and keeps the document saved', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    await title(p, 'Add layer').click()
    await saved(p)
    const before = await rows(p)
    await button(p, 'Layer 1').click()
    await expect(button(p, 'Layer 1')).toHaveAttribute('aria-pressed', 'true')
    await p.waitForTimeout(1500)
    await expect(p.getByText('Saved locally')).toBeVisible()
    expect(await rows(p)).toEqual(before)
  })
})

test.describe('failed and refused opens', () => {
  test('a failed open writes only the pre-switch save of the current document', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    const id = await currentId(p)
    const before = await rows(p)
    await draw(p)
    // A project that passes validation but whose layer image cannot be decoded.
    const broken = project(320, 200, 1, 'data:image/png;base64,AAAA')
    await importFile(p, 'broken.inkproj', pack(broken))
    await expect(p.getByText('Could not decode a raster layer')).toBeVisible()
    await expect(tab(p, id)).toHaveAttribute('aria-pressed', 'true')
    await saved(p)
    await p.keyboard.press('Escape')
    const after = await rows(p)
    expect(after.map((r) => r.id)).toEqual(before.map((r) => r.id))
    for (const row of after)
      if (row.title !== id)
        expect(row).toEqual(before.find((b) => b.id === row.id))
    const current = after.find((r) => r.title === id)!
    expect(unpack(current.file).layers.map((l) => l.png)).toEqual(
      (await exported(p)).layers.map((l) => l.png),
    )
  })
})

test.describe('memory budget', () => {
  // A budget of 64 MiB, so small documents exceed it without the test
  // allocating much memory.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'deviceMemory', {
        value: 0.25,
        configurable: true,
      }),
    )
  })

  test('resize beyond the budget is refused before any change', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    const before = await rows(p)
    await title(p, 'Studio menu').click()
    await button(p, 'Resize canvas').click()
    await p.getByLabel('Width (px)').fill('4096')
    await p.getByLabel('Height (px)').fill('4096')
    await button(p, 'Resize copy').click()
    await expect(
      p.getByText(/^This needs about \d+ MiB of canvas memory/),
    ).toBeVisible()
    await p.keyboard.press('Escape')
    await expect(canvas(p)).toHaveAttribute('width', '1280')
    expect(await rows(p)).toEqual(before)
  })

  test('over-budget import asks every time and cancel changes nothing', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    const before = await rows(p)
    const big = pack(project(2048, 2048, 3))
    const questions: string[] = []
    p.once('dialog', (d) => {
      questions.push(d.message())
      void d.dismiss()
    })
    await importFile(p, 'big.inkproj', big)
    await expect.poll(() => questions.length).toBe(1)
    await expect(canvas(p)).toHaveAttribute('width', '1280')
    expect(await rows(p)).toEqual(before)
    await p.keyboard.press('Escape')
    p.once('dialog', (d) => {
      questions.push(d.message())
      void d.accept()
    })
    await importFile(p, 'big.inkproj', big)
    await expect(canvas(p)).toHaveAttribute('width', '2048')
    expect(questions).toHaveLength(2)
    expect(questions[1]).toMatch(
      /^This project needs about \d+ MiB of canvas memory, more than the 64 MiB limit\./,
    )
    // Growth stays refused, but the artwork can still be exported.
    await title(p, 'Add layer').click()
    await expect(
      p.getByText(/^This needs about \d+ MiB of canvas memory/),
    ).toBeVisible()
    await title(p, 'Studio menu').click()
    await button(p, 'Export artwork').click()
    const download = p.waitForEvent('download')
    await button(p, 'Download PNG').click()
    expect((await download).suggestedFilename()).toBe('Imported.png')
  })
})

test('engine start failure shows a message and keeps the library usable', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      if (this.closest('.viewport')) return null
      return (original as (...a: unknown[]) => unknown).apply(this, args)
    } as typeof original
  })
  await open(p)
  const message = 'This browser could not start the drawing canvas.'
  await expect(p.getByText(message)).toBeVisible()
  await button(p, 'Start drawing').click()
  await expect(p.getByText(message)).toBeVisible()
  await button(p, 'Library').click()
  await button(p, 'Samples').click()
  await expect(p.getByText('Red Fuji')).toBeVisible()
})
