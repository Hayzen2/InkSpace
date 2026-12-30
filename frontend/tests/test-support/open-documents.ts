// Several open documents in the studio, for the workspace specs.
import { randomBytes } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { expect, type BrowserContext, type Page } from '@playwright/test'
import { fullRow, projectFile, seed } from './library-projects'
import { storeProject, type ProjectRow } from './project-database'
import {
  button,
  canvas,
  card,
  dialog,
  isSaved,
  menu,
  title,
} from './studio-actions'

export const strip = (p: Page) =>
  p.getByRole('navigation', { name: 'Open documents' })
export const tab = (p: Page, name: string) =>
  strip(p).getByRole('button', { name, exact: true })
export const names = (p: Page) => strip(p).locator('.tab-title').allInnerTexts()

export const isActive = (p: Page, name: string) =>
  expect(tab(p, name)).toHaveAttribute('aria-pressed', 'true')
export async function switchTo(p: Page, name: string) {
  await tab(p, name).click()
  await isActive(p, name)
}
// The questions before a document closes. Their titles name it.
export const unsavedQuestion = (p: Page, name: string) =>
  dialog(p, `Save changes to “${name}”?`)
export const notSavedQuestion = (p: Page, name: string) =>
  dialog(p, `Changes to “${name}” are not saved`)

export const closeTab = (p: Page, name: string) =>
  button(p, 'Close ' + name).click()

export const states = (p: Page) =>
  strip(p)
    .locator('.tab-title')
    .evaluateAll((all) =>
      all.map((tab) =>
        document
          .getElementById(tab.getAttribute('aria-describedby')!)!
          .getAttribute('aria-label'),
      ),
    )

export async function goToLibrary(p: Page) {
  await menu(p, 'Library')
  await expect(p.getByRole('heading', { name: 'Library' })).toBeVisible()
}
export const openCard = (p: Page, name: string) =>
  card(p, name).getByRole('button').first().click()

// Small stored projects of one colour each, with different sizes.
const COLORS = ['#cc2222', '#22aa44', '#2255cc', '#aa7722', '#7733aa']
export const sizeOf = (index: number) => ({
  width: 60 + index * 20,
  height: 40 + index * 10,
})
export async function openProjects(
  p: Page,
  context: BrowserContext,
  titles: string[],
  options: { autosave?: boolean } = {},
) {
  if (options.autosave === false)
    await context.addInitScript(() => {
      // Pages without an address of their own have no storage.
      if (location.protocol.startsWith('http'))
        localStorage.setItem('autosave', 'false')
    })
  const tool = await seed(
    context,
    titles.map((name, index) => {
      const { width, height } = sizeOf(index)
      return fullRow(
        name,
        { width, height, updatedAt: 100 - index },
        {
          background: COLORS[index % COLORS.length],
          width,
          height,
          layers: [
            {
              id: 'layer',
              name: 'Layer of ' + name,
              visible: true,
              opacity: 1,
              png: '',
            },
          ],
        },
      )
    }),
  )
  await p.goto('/')
  await button(p, 'Library').first().click()
  for (const [index, name] of titles.entries()) {
    if (index) await goToLibrary(p)
    await openCard(p, name)
    await isActive(p, name)
    await isSaved(p)
  }
  return tool
}

export const newCanvas = async (p: Page, name: string) => {
  await title(p, 'New canvas').click()
  await p.getByLabel('Project name').fill(name)
  await button(p, 'Create canvas').click()
  await isActive(p, name)
}

// Fails every write of projects, as a full disk does. Returns a way to end it.
export async function fillStorage(p: Page) {
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    Object.assign(window, {
      freeStorage: () => (IDBObjectStore.prototype.put = put),
    })
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'files')
        throw new DOMException('Full', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  return () =>
    p.evaluate(() =>
      (window as unknown as { freeStorage(): void }).freeStorage(),
    )
}

// A picture that hardly compresses, so its project is large enough to be packed in a
// worker.
export function noisePng(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const size = Buffer.alloc(4)
    size.writeUInt32BE(data.length)
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  // Eight bits for each of red, green and blue.
  header.set([8, 2, 0, 0, 0], 8)
  const rows = Array.from({ length: height }, () =>
    Buffer.concat([Buffer.alloc(1), randomBytes(width * 3)]),
  )
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ])
  return 'data:image/png;base64,' + png.toString('base64')
}
export const LARGE = { width: 400, height: 300 }
export const largeRow = (id: string, changes: Partial<ProjectRow> = {}) => {
  const { width, height } = LARGE
  return fullRow(
    id,
    { ...LARGE, ...changes },
    {
      ...LARGE,
      layers: [
        {
          id: 'layer',
          name: 'Layer of ' + id,
          visible: true,
          opacity: 1,
          png: noisePng(width, height),
        },
      ],
    },
  )
}

// Holds the workers that pack large projects, and counts them.
export async function holdPacking(p: Page) {
  await p.evaluate(() => {
    const held: (() => void)[] = []
    const counts = { started: 0, running: 0, most: 0 }
    const { postMessage } = Worker.prototype
    const post = postMessage as (...args: unknown[]) => void
    const prepared = new WeakSet<Worker>()
    let holding = true
    Object.assign(window, {
      packing: {
        counts,
        next: () => held.shift()?.(),
        all() {
          holding = false
          while (held.length) held.shift()!()
        },
      },
    })
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      // The first message holds the program, the second one the project.
      if (!prepared.has(this)) {
        prepared.add(this)
        return post.apply(this, args)
      }
      counts.started++
      counts.running++
      counts.most = Math.max(counts.most, counts.running)
      this.addEventListener('message', () => counts.running--, { once: true })
      const go = () => post.apply(this, args)
      if (holding) held.push(go)
      else go()
    }
  })
  type Held = {
    packing: {
      counts: { started: number; running: number; most: number }
      next(): void
      all(): void
    }
  }
  return {
    counts: () =>
      p.evaluate(() => ({ ...(window as unknown as Held).packing.counts })),
    started: (count: number) =>
      p.waitForFunction(
        (count) => (window as unknown as Held).packing.counts.started >= count,
        count,
      ),
    next: () => p.evaluate(() => (window as unknown as Held).packing.next()),
    all: () => p.evaluate(() => (window as unknown as Held).packing.all()),
  }
}

export const viewOf = (p: Page) =>
  p.locator('.sheet').evaluate((sheet: HTMLElement) => sheet.style.transform)

// Holds the pictures of layers whose address has this ending, before they load.
export async function holdLayerImages(p: Page, ending = '') {
  await p.evaluate((ending) => {
    const { prototype } = HTMLImageElement
    const src = Object.getOwnPropertyDescriptor(prototype, 'src')!
    const loads: Promise<void>[] = []
    let letGo = () => {}
    const released = new Promise<void>((resolve) => (letGo = resolve))
    const held = {
      asked: 0,
      async release() {
        letGo()
        await Promise.all(loads)
      },
    }
    Object.assign(window, { heldLayers: held })
    Object.defineProperty(prototype, 'src', {
      ...src,
      set(this: HTMLImageElement, url: string) {
        // What the page shows and small previews are not affected.
        if (this.isConnected || !this.onload || !url.endsWith(ending))
          return src.set!.call(this, url)
        held.asked++
        loads.push(
          new Promise((resolve) => {
            for (const end of ['load', 'error'])
              this.addEventListener(end, () => resolve())
          }),
        )
        void released.then(() => src.set!.call(this, url))
      },
    })
  }, ending)
  type Held = { heldLayers: { asked: number; release(): Promise<void> } }
  return {
    asked: () =>
      p.waitForFunction(() => (window as unknown as Held).heldLayers.asked),
    // Resolves when the held images have loaded.
    release: () =>
      p.evaluate(() => (window as unknown as Held).heldLayers.release()),
  }
}

// Replaces a stored project, as another tab with the app does.
export const YELLOW = '#ffee00'
export async function changeElsewhere(
  tool: Page,
  id: string,
  content: object = { background: YELLOW },
) {
  await storeProject(
    tool,
    { id, title: id, revision: 'elsewhere' },
    projectFile(id, id, content),
  )
  await tool.evaluate((id) => {
    const channel = new BroadcastChannel('inkspace-projects')
    channel.postMessage(id)
    channel.close()
  }, id)
}

// What the canvas shows, once it is painted.
export async function picture(p: Page) {
  await p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
  // Text of this kind passes quickly, also for a large canvas.
  const url = await canvas(p).evaluate(async (c: HTMLCanvasElement) => {
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    const reader = new FileReader()
    reader.readAsDataURL(new Blob([data]))
    await new Promise((resolve) => (reader.onload = resolve))
    return reader.result as string
  })
  return url.slice(url.indexOf(',') + 1)
}
// WebKit rounds the edges of a line by one step when it paints only a part of the
// canvas, and by another one after an undo, also without other documents.
export async function showsPicture(p: Page, expected: string) {
  const rounding =
    p.context().browser()!.browserType().name() === 'webkit' ? 2 : 0
  const now = await picture(p)
  if (now === expected) return
  const [shown, wanted] = [now, expected].map((data) =>
    Buffer.from(data, 'base64'),
  )
  expect(shown.length).toBe(wanted.length)
  expect(
    shown.reduce((most, v, i) => Math.max(most, Math.abs(v - wanted[i])), 0),
  ).toBeLessThanOrEqual(rounding)
}
