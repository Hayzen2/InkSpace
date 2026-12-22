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
    // The old "Saved locally" stays on screen during the switch, so wait for
    // the switch itself: until then pointer input is ignored, and the held
    // save could go to the pre-switch save of "Second".
    await expect(tab(p, first)).toHaveAttribute('aria-pressed', 'true')
    await expect(p.locator('main')).toHaveAttribute('aria-busy', 'false')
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

test.describe('autosave status', () => {
  test('a stale save never marks the document saved', async ({ page: p }) => {
    await open(p)
    await start(p)
    const id = await currentId(p)
    await holdSaves(p, 2500)
    await draw(p)
    await expect(p.getByText('Saving…')).toBeVisible({ timeout: 5000 })
    // With autosave off, the second stroke is only saved when asked, so the
    // held save of the first stroke is the only write that can finish.
    await title(p, 'Studio menu').click()
    await button(p, 'Preferences').click()
    await p.getByLabel('Autosave locally').uncheck()
    await p.keyboard.press('Escape')
    await draw(p, [0.2, 0.7], [0.7, 0.8])
    await expect
      .poll(async () => {
        const row = (await rows(p)).find((r) => r.title === id)!
        return unpack(row.file).layers[0].png !== ''
      })
      .toBe(true)
    await expect(p.getByText('Unsaved')).toBeVisible()
    await expect(p.getByText('Saved locally')).toHaveCount(0)
  })

  test('renaming the open project in the library updates the tab and the next save', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    const id = await currentId(p)
    await title(p, 'Studio menu').click()
    await button(p, 'Library').click()
    await button(p, 'Local').click()
    await button(p, 'Options for ' + id).click()
    await p.getByLabel('Project name').fill('Library title')
    await button(p, 'Rename').click()
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await p.getByRole('article').getByText('Library title').click()
    await expect(tab(p, 'Library title')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await draw(p)
    await saved(p)
    const stored = await rows(p)
    expect(stored.map((r) => r.title)).toEqual(['Library title'])
    const doc = unpack(stored[0].file)
    expect(doc.title).toBe('Library title')
    expect(doc.layers[0].png).not.toBe('')
  })
})

// Projects built in the page from rectangles, so the expected pixels are
// known. Colours keep alpha at 0.25 or more: browsers store pixels
// premultiplied, which can shift translucent values by a level or two.
type Fill = [x: number, y: number, w: number, h: number, css: string]
type FixtureLayer = {
  name: string
  visible?: boolean
  opacity?: number
  blend?: string
  locked?: boolean
  fills: Fill[]
}

async function fixture(
  p: Page,
  width: number,
  height: number,
  background: string,
  layers: FixtureLayer[],
) {
  const pngs = await p.evaluate(
    ({ width, height, layers }) =>
      layers.map((l) => {
        const c = document.createElement('canvas')
        c.width = width
        c.height = height
        const x = c.getContext('2d')!
        for (const [fx, fy, w, h, css] of l.fills) {
          x.fillStyle = css
          x.fillRect(fx, fy, w, h)
        }
        return c.toDataURL('image/png')
      }),
    { width, height, layers },
  )
  return {
    version: 1,
    id: crypto.randomUUID(),
    title: 'Fixture',
    width,
    height,
    background,
    layers: layers.map((l, i) => ({
      id: crypto.randomUUID(),
      name: l.name,
      visible: l.visible ?? true,
      opacity: l.opacity ?? 1,
      ...(l.blend ? { blend: l.blend } : {}),
      ...(l.locked ? { locked: true } : {}),
      png: pngs[i],
    })),
  }
}

async function openFixture(p: Page, doc: { width: number }) {
  await importFile(p, 'fixture.inkproj', pack(doc))
  await expect(canvas(p)).toHaveAttribute('width', String(doc.width))
  await saved(p)
}

// Waits until the renderer has drawn any pending rectangle.
const frame = (p: Page) =>
  p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )

async function sample(p: Page, points: [number, number][]) {
  await frame(p)
  return canvas(p).evaluate((c: HTMLCanvasElement, points) => {
    const ctx = c.getContext('2d')!
    return points.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data))
  }, points)
}

// Keeps a copy of the whole screen canvas in the page and returns its index,
// so large buffers are compared without leaving the browser.
async function snap(p: Page) {
  await frame(p)
  return canvas(p).evaluate((c: HTMLCanvasElement) => {
    const w = window as unknown as { snaps?: Uint8ClampedArray[] }
    w.snaps ??= []
    w.snaps.push(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data)
    return w.snaps.length - 1
  })
}

const differences = (p: Page, a: number, b: number) =>
  p.evaluate(
    ([a, b]) => {
      const s = (window as unknown as { snaps: Uint8ClampedArray[] }).snaps
      let bytes = 0,
        max = 0
      for (let i = 0; i < s[a].length; i++) {
        const d = Math.abs(s[a][i] - s[b][i])
        if (d) {
          bytes++
          max = Math.max(max, d)
        }
      }
      return { bytes, max }
    },
    [a, b],
  )

// Pixels with any opacity in a PNG data URL (0 for an empty layer).
const covered = (p: Page, png: string) =>
  p.evaluate(async (png) => {
    if (!png) return 0
    const img = new Image()
    img.src = png
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const d = ctx.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 3; i < d.length; i += 4) if (d[i]) n++
    return n
  }, png)

// Source-over of straight-alpha colours onto an opaque colour.
function over(
  dst: number[],
  layers: { rgba: number[]; opacity: number }[],
): number[] {
  let out = dst.slice(0, 3)
  for (const { rgba, opacity } of layers) {
    const a = rgba[3] * opacity
    out = out.map((v, i) => rgba[i] * a + v * (1 - a))
  }
  return [...out.map(Math.round), 255]
}

function expectClose(actual: number[][], expected: number[][], tolerance = 2) {
  for (let i = 0; i < expected.length; i++)
    for (let c = 0; c < 4; c++)
      expect(
        Math.abs(actual[i][c] - expected[i][c]),
        `point ${i} channel ${c}: ${actual[i]} vs ${expected[i]}`,
      ).toBeLessThanOrEqual(tolerance)
}

test.describe('compositing and redraws', () => {
  test('normal compositing matches the reference within 2 levels', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    const base = { rgba: [200, 40, 40, 1], opacity: 1 }
    const glaze = { rgba: [40, 60, 200, 0.6], opacity: 0.5 }
    await openFixture(
      p,
      await fixture(p, 200, 120, '#ffffff', [
        { name: 'Base', fills: [[0, 0, 120, 120, 'rgba(200,40,40,1)']] },
        {
          name: 'Glaze',
          opacity: 0.5,
          fills: [[60, 0, 140, 120, 'rgba(40,60,200,0.6)']],
        },
        {
          name: 'Hidden',
          visible: false,
          fills: [[0, 0, 200, 120, 'rgb(0,200,0)']],
        },
      ]),
    )
    const white = [255, 255, 255]
    const points: [number, number][] = [
      [30, 60],
      [90, 60],
      [160, 60],
    ]
    expectClose(await sample(p, points), [
      over(white, [base]),
      over(white, [base, glaze]),
      over(white, [glaze]),
    ])
    // Swapped order: Base above Glaze.
    await button(p, 'Base').click()
    await title(p, 'Move up').click()
    expectClose(await sample(p, points), [
      over(white, [base]),
      over(white, [glaze, base]),
      over(white, [glaze]),
    ])
  })

  for (const background of ['#ffffff', 'transparent'])
    test(`partial frames equal a full redraw on a ${background} background`, async ({
      page: p,
    }) => {
      await open(p)
      await start(p)
      await openFixture(
        p,
        await fixture(p, 200, 120, background, [
          {
            name: 'Base',
            fills: [
              [0, 0, 120, 120, 'rgb(230,120,40)'],
              [20, 20, 60, 40, 'rgba(20,90,160,0.5)'],
            ],
          },
          {
            name: 'Multiply',
            blend: 'multiply',
            fills: [[40, 10, 100, 80, 'rgba(120,200,90,0.8)']],
          },
          {
            name: 'Screen',
            blend: 'screen',
            fills: [[90, 30, 90, 70, 'rgba(60,40,200,0.7)']],
          },
          {
            name: 'Overlay',
            blend: 'overlay',
            opacity: 0.3,
            fills: [[10, 50, 170, 50, 'rgba(250,230,30,0.9)']],
          },
        ]),
      )
      const before = await snap(p)
      // Overlapping strokes on every layer, then erasing across them.
      for (const [name, from, to] of [
        ['Overlay', [0.1, 0.2], [0.9, 0.8]],
        ['Screen', [0.1, 0.8], [0.9, 0.2]],
        ['Multiply', [0.2, 0.1], [0.4, 0.9]],
        ['Base', [0.6, 0.1], [0.5, 0.9]],
      ] as const) {
        await button(p, name).click()
        await draw(p, [...from], [...to])
      }
      await title(p, 'eraser').click()
      await draw(p, [0.05, 0.5], [0.95, 0.45])
      await title(p, 'brush').click()
      const partial = await snap(p)
      expect((await differences(p, before, partial)).bytes).toBeGreaterThan(0)
      // A visibility change redraws the whole document.
      await p.getByRole('button', { name: 'Visibility Base' }).click()
      const hidden = await snap(p)
      expect((await differences(p, partial, hidden)).bytes).toBeGreaterThan(0)
      await p.getByRole('button', { name: 'Visibility Base' }).click()
      const full = await snap(p)
      expect(await differences(p, partial, full)).toEqual({ bytes: 0, max: 0 })
    })
})

test.describe('strokes and layers', () => {
  test('a stroke changes only the layer active at its start', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    await title(p, 'Add layer').click()
    await saved(p)
    const box = (await canvas(p).boundingBox())!
    const at = (fx: number, fy: number) => ({
      pointerId: 9,
      pointerType: 'pen',
      pressure: 0.8,
      clientX: box.x + box.width * fx,
      clientY: box.y + box.height * fy,
      button: 0,
    })
    // A pen stroke made of dispatched events, so the mouse stays free to
    // choose another layer while the stroke is still down.
    await canvas(p).dispatchEvent('pointerdown', at(0.3, 0.3))
    await button(p, 'Layer 1').click()
    await expect(button(p, 'Layer 1')).toHaveAttribute('aria-pressed', 'true')
    for (const f of [0.35, 0.4, 0.45, 0.5])
      await canvas(p).dispatchEvent('pointermove', at(f, f))
    await canvas(p).dispatchEvent('pointerup', at(0.5, 0.5))
    await saved(p)
    const [bottom, top] = (await exported(p)).layers
    expect(await covered(p, bottom.png)).toBe(0)
    expect(await covered(p, top.png)).toBeGreaterThan(0)
  })

  test('hidden and locked layers reject strokes', async ({ page: p }) => {
    await open(p)
    await start(p)
    const visibility = p.getByRole('button', { name: 'Visibility Layer 1' })
    await visibility.click()
    await draw(p)
    await expect(title(p, 'Undo')).toBeDisabled()
    await expect(p.getByText('Choose a visible, unlocked layer')).toBeVisible()
    await visibility.click()
    await title(p, 'Lock layer').click()
    await draw(p)
    await expect(title(p, 'Undo')).toBeDisabled()
    await saved(p)
    expect(await covered(p, (await exported(p)).layers[0].png)).toBe(0)
    await p.keyboard.press('Escape')
    await title(p, 'Lock layer').click()
    await draw(p)
    await expect(title(p, 'Undo')).toBeEnabled()
  })

  test('a footprint overlapping the edge paints only inside', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    const before = await rows(p)
    const box = (await canvas(p).boundingBox())!
    const right = box.x + box.width
    const at = (fy: number) => box.y + box.height * fy
    // Strokes start only on the canvas; pointer capture keeps the samples
    // coming once the pointer leaves it.
    const stroke = async (points: [number, number][]) => {
      await p.mouse.move(...points[0])
      await p.mouse.down()
      for (const point of points.slice(1))
        await p.mouse.move(...point, { steps: 8 })
      await p.mouse.up()
    }
    // Pressing beside the canvas starts nothing: no history, no save.
    await stroke([
      [box.x - 20, at(0.3)],
      [box.x - 20, at(0.7)],
    ])
    await expect(title(p, 'Undo')).toBeDisabled()
    expect(await inked(p)).toBe(0)
    expect(await rows(p)).toEqual(before)
    // Along the left edge, one CSS pixel outside: the footprints reach into
    // the first columns.
    await stroke([
      [box.x + 3, at(0.3)],
      [box.x - 1, at(0.3)],
      [box.x - 1, at(0.7)],
    ])
    await expect(title(p, 'Undo')).toBeEnabled()
    // Well outside the right edge: those footprints paint nothing.
    await stroke([
      [right - 3, at(0.3)],
      [right + 40, at(0.3)],
      [right + 40, at(0.7)],
    ])
    const y = 0.6 * 800
    const [left, inner, far] = await sample(p, [
      [0, y],
      [40, y],
      [1279, y],
    ])
    expect(left[0]).toBeLessThan(250)
    expect(inner).toEqual([255, 255, 255, 255])
    expect(far).toEqual([255, 255, 255, 255])
    await expect(canvas(p)).toHaveAttribute('width', '1280')
  })

  test('zooming during a stroke keeps samples under the pointer', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    // Smoothing makes samples trail the pointer; without it each sample is
    // exactly where the pointer is, which is what this test measures.
    await p.getByRole('slider', { name: /^Smoothing/ }).fill('0')
    const zoom = p.locator('.status output')
    const before = await zoom.textContent()
    const box = (await canvas(p).boundingBox())!
    await p.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
    await p.mouse.down()
    await p.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.55, {
      steps: 3,
    })
    for (let i = 0; i < 3; i++) await p.mouse.wheel(0, -100)
    await expect(zoom).not.toHaveText(before!)
    const after = (await canvas(p).boundingBox())!
    // The canvas grows around its centre, so a point near the corner moves
    // far in document pixels.
    const end = { x: box.x + box.width * 0.85, y: box.y + box.height * 0.85 }
    await p.mouse.move(end.x, end.y, { steps: 6 })
    await p.mouse.up()
    const map = (b: typeof box) => [
      Math.round(((end.x - b.x) * 1280) / b.width),
      Math.round(((end.y - b.y) * 800) / b.height),
    ]
    const [nx, ny] = map(after)
    const [ox, oy] = map(box)
    // The two mappings are far enough apart to tell which one was used.
    expect(Math.hypot(nx - ox, ny - oy)).toBeGreaterThan(40)
    const [under, old] = await sample(p, [
      [nx, ny],
      [ox, oy],
    ])
    expect(under[0]).toBeLessThan(250)
    expect(old).toEqual([255, 255, 255, 255])
  })

  test('fully erased transparent document exports transparent pixels', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    await openFixture(
      p,
      await fixture(p, 200, 120, 'transparent', [
        { name: 'Ink', fills: [[60, 40, 80, 40, 'rgb(30,30,30)']] },
      ]),
    )
    await p.getByRole('slider', { name: /^Size/ }).fill('300')
    await title(p, 'eraser').click()
    await draw(p, [0.1, 0.5], [0.9, 0.5])
    await saved(p)
    await title(p, 'Export artwork').click()
    const download = p.waitForEvent('download')
    await button(p, 'Download PNG').click()
    const bytes = readFileSync(await (await download).path())
    const png = 'data:image/png;base64,' + bytes.toString('base64')
    expect(await covered(p, png)).toBe(0)
  })
})

test.describe('artwork stability', () => {
  test('artwork survives theme, inspector, drawer, focus mode, dialogs and window resizing', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    await draw(p)
    await draw(p, [0.2, 0.8], [0.8, 0.2])
    const reference = await snap(p)
    const same = async (step: string) =>
      expect(await differences(p, reference, await snap(p)), step).toEqual({
        bytes: 0,
        max: 0,
      })
    await title(p, 'Studio menu').click()
    await button(p, 'Preferences').click()
    await button(p, 'Midnight Ink').click()
    await p.keyboard.press('Escape')
    await same('theme')
    await title(p, 'Toggle inspector').click()
    await same('inspector closed')
    await title(p, 'Toggle inspector').click()
    await p.getByRole('separator').press('ArrowLeft')
    await same('inspector resized')
    await title(p, 'Canvas mode').click()
    await same('focus mode')
    await title(p, 'Exit canvas mode').click()
    await title(p, 'Export artwork').click()
    await expect(p.getByRole('dialog')).toBeVisible()
    await same('dialog open')
    await p.keyboard.press('Escape')
    await same('dialog closed')
    await p.setViewportSize({ width: 768, height: 1024 })
    await same('narrow window')
    await title(p, 'Layers').click()
    await expect(p.getByRole('complementary')).toBeVisible()
    await same('drawer open')
    await title(p, 'Close inspector').click()
    await p.setViewportSize({ width: 1440, height: 900 })
    await same('wide window')
  })

  test('device scale factor 2 maps the pointer and stores the same pixels', async ({
    page: p,
    browser,
  }, info) => {
    const { baseURL, viewport, locale, colorScheme, reducedMotion } =
      info.project.use
    const sharp = await browser.newContext({
      baseURL,
      viewport,
      locale,
      colorScheme,
      reducedMotion,
      deviceScaleFactor: 2,
    })
    const q = await sharp.newPage()
    const problems: string[] = []
    q.on('pageerror', (e) => problems.push(e.message))
    q.on('console', (m) => {
      if (m.type() === 'error') problems.push(m.text())
    })
    const hashes: string[] = []
    for (const page of [p, q]) {
      await open(page)
      await start(page)
      await draw(page, [0.5, 0.5], [0.7, 0.6])
      await saved(page)
      // The start of the stroke is under the pointer.
      const [center] = await sample(page, [[640, 400]])
      expect(center[0]).toBeLessThan(100)
      await frame(page)
      hashes.push(
        await canvas(page).evaluate(async (c: HTMLCanvasElement) => {
          const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
          const digest = await crypto.subtle.digest('SHA-256', d.data)
          return Array.from(new Uint8Array(digest)).join(',')
        }),
      )
    }
    expect(await q.evaluate(() => devicePixelRatio)).toBe(2)
    await expect(canvas(q)).toHaveAttribute('width', '1280')
    expect(hashes[1]).toBe(hashes[0])
    expect(problems).toEqual([])
    await sharp.close()
  })
})

test.describe('documents and tabs', () => {
  test('25 new canvases in a row leave a working canvas and no console errors', async ({
    page: p,
  }) => {
    // Twenty-five create-and-save cycles take longer than one normal test.
    test.slow()
    await open(p)
    await start(p)
    for (let i = 1; i <= 25; i++) await newCanvas(p, `Canvas ${i}`)
    await draw(p)
    await saved(p)
    expect(await inked(p)).toBeGreaterThan(0)
    await expect(title(p, 'Undo')).toBeEnabled()
  })

  test('rapid tab switching opens only the last project', async ({
    page: p,
  }) => {
    await open(p)
    await start(p)
    const first = await currentId(p)
    await draw(p)
    await saved(p)
    await newCanvas(p, 'Second')
    await newCanvas(p, 'Third')
    for (const name of [first, 'Second', 'Third', first, 'Second'])
      await tab(p, name).click()
    await expect(tab(p, 'Second')).toHaveAttribute('aria-pressed', 'true')
    await saved(p)
    await expect(p.locator('main')).not.toHaveAttribute('aria-busy', 'true')
    await expect(tab(p, 'Second')).toHaveAttribute('aria-pressed', 'true')
    expect(await inked(p)).toBe(0)
    await tab(p, first).click()
    await expect(tab(p, first)).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => inked(p)).toBeGreaterThan(0)
  })

  test('drawing and export work offline without a backend', async ({
    page: p,
    context,
  }) => {
    const failed: string[] = []
    p.on('requestfailed', (r) => failed.push(r.url()))
    await open(p)
    await context.setOffline(true)
    await start(p)
    await draw(p)
    await saved(p)
    expect(await inked(p)).toBeGreaterThan(0)
    await title(p, 'Export artwork').click()
    const download = p.waitForEvent('download')
    await button(p, 'Download PNG').click()
    expect((await download).suggestedFilename()).toMatch(/\.png$/)
    expect(failed).toEqual([])
    await context.setOffline(false)
  })
})

// The preview build ships no WASM brush. tests/stack/wasm.spec.ts checks the
// same dab against the WASM build, where the brush grain varies the alpha.
test('without the WASM build, a wide dab has one alpha value inside', async ({
  page: p,
}) => {
  await open(p)
  await start(p)
  await expect(p.locator('.status')).toContainText('Canvas 2D')
  await p.getByRole('slider', { name: /^Size/ }).fill('80')
  await canvas(p).click()
  await saved(p)
  const png = (await exported(p)).layers[0].png
  const alpha = await p.evaluate(async (png) => {
    const img = new Image()
    img.src = png
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const d = ctx.getImageData(640, 0, 1, c.height).data
    const covered: number[] = []
    for (let i = 3; i < d.length; i += 4) if (d[i]) covered.push(d[i])
    const third = Math.floor(covered.length / 3)
    return covered.slice(third, covered.length - third)
  }, png)
  expect(alpha.length).toBeGreaterThan(10)
  expect(new Set(alpha)).toEqual(new Set([255]))
})

test('the baseline fixture project looks the same as in the baseline build', async ({
  page: p,
}) => {
  const read = (name: string) =>
    readFileSync(new URL(`../src/editor/fixtures/${name}`, import.meta.url))
  const reference = JSON.parse(read('baseline-v1.pixels.json').toString())
  await open(p)
  await start(p)
  await importFile(p, 'baseline-v1.inkproj', read('baseline-v1.inkproj'))
  await expect(canvas(p)).toHaveAttribute('width', String(reference.width))
  await saved(p)
  await frame(p)
  // Pixels are compared premultiplied: at low alpha the stored colour of a
  // pixel can differ a lot between browsers without any visible difference.
  const result = await canvas(p).evaluate(
    (c: HTMLCanvasElement, expected: string) => {
      const want = Uint8Array.from(atob(expected), (ch) => ch.charCodeAt(0))
      const got = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      let worst = 0,
        opaque = 0
      for (let i = 0; i < want.length; i += 4) {
        const [a, b] = [want[i + 3], got[i + 3]]
        if (a === 255 || b === 255) {
          for (let k = 0; k < 4; k++) if (want[i + k] !== got[i + k]) opaque++
          continue
        }
        worst = Math.max(worst, Math.abs(a - b))
        for (let k = 0; k < 3; k++)
          worst = Math.max(
            worst,
            Math.abs((want[i + k] * a) / 255 - (got[i + k] * b) / 255),
          )
      }
      return { worst: Math.round(worst * 100) / 100, opaque }
    },
    reference.composite,
  )
  expect(result.opaque).toBe(0)
  expect(result.worst).toBeLessThanOrEqual(2)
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
