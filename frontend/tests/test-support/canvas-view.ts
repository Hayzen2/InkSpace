// Where the canvas is on the screen, for the specs about the view. Positions come from
// the browser itself, never from the calculations of the app.
import { expect, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { button, canvas, chooseFile, isSaved, menu } from './studio-actions'

export interface Point {
  x: number
  y: number
}
export const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export const viewport = (p: Page) => p.locator('.viewport')
export const zoomText = (p: Page) => p.locator('.status output').innerText()
// The matrix on the sheet, as the app wrote it.
export const matrixOf = (p: Page) =>
  p.locator('.sheet').evaluate((sheet) => {
    const text = (sheet as HTMLElement).style.transform
    return text
      .slice(text.indexOf('(') + 1, -1)
      .split(',')
      .map(Number)
  })

export const nextFrames = (p: Page) =>
  p.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )

// How the document lies in the window: its origin, and one document pixel to the right
// and down. Browsers round positions inside a page, which a large zoom would magnify, so
// the elements that show it are at whole pixels and far apart.
async function layoutOf(p: Page) {
  await nextFrames(p)
  const [origin, right, down] = await p.locator('.sheet').evaluate((sheet) =>
    [
      [0, 0],
      [1000, 0],
      [0, 1000],
    ].map(([x, y]) => {
      const marker = document.createElement('i')
      marker.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:0;height:0;border:0;margin:0;padding:0`
      sheet.append(marker)
      const box = marker.getBoundingClientRect()
      marker.remove()
      return { x: box.left, y: box.top }
    }),
  )
  const step = (to: Point) => ({
    x: (to.x - origin.x) / 1000,
    y: (to.y - origin.y) / 1000,
  })
  return { origin, right: step(right), down: step(down) }
}

// Where the browser shows points of the document, in the window.
export async function placesOf(p: Page, points: Point[]): Promise<Point[]> {
  const { origin, right, down } = await layoutOf(p)
  return points.map(({ x, y }) => ({
    x: origin.x + x * right.x + y * down.x,
    y: origin.y + x * right.y + y * down.y,
  }))
}
export const placeOf = async (p: Page, point: Point) =>
  (await placesOf(p, [point]))[0]

// The point of the document that the browser shows at a place in the window.
export async function documentAt(p: Page, client: Point): Promise<Point> {
  const { origin, right, down } = await layoutOf(p)
  const [x, y] = [client.x - origin.x, client.y - origin.y]
  const area = right.x * down.y - down.x * right.y
  return {
    x: (down.y * x - down.x * y) / area,
    y: (right.x * y - right.y * x) / area,
  }
}

export async function middleOf(p: Page): Promise<Point> {
  const box = (await viewport(p).boundingBox())!
  return {
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
  }
}

type Fill = [x: number, y: number, width: number, height: number, css: string]
export interface Artwork {
  width: number
  height: number
  background?: string
  dpi?: number
  layers?: { name?: string; fills?: Fill[]; [property: string]: unknown }[]
}
// Opens a project whose layers hold these rectangles.
export async function openArtwork(p: Page, artwork: Artwork) {
  if (p.url() === 'about:blank') await p.goto('/')
  const { width, height, layers = [{}] } = artwork
  const pngs = await p.evaluate(
    ({ width, height, layers }) =>
      layers.map(({ fills = [] }) => {
        if (!fills.length) return ''
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')!
        for (const [x, y, w, h, css] of fills) {
          context.fillStyle = css
          context.fillRect(x, y, w, h)
        }
        const png = canvas.toDataURL('image/png')
        canvas.width = 0
        return png
      }),
    { width, height, layers },
  )
  const project = {
    version: 1,
    id: crypto.randomUUID(),
    title: 'Artwork',
    dpi: 96,
    background: '#ffffff',
    ...artwork,
    layers: layers.map((layer, i) => ({
      id: `layer-${i + 1}`,
      name: `Layer ${i + 1}`,
      visible: true,
      opacity: 1,
      ...layer,
      fills: undefined,
      png: pngs[i],
    })),
  }
  if (await canvas(p).isVisible()) await menu(p, 'Import project')
  // The home page and the library name it differently.
  else
    await button(p, /^(Open file|Import)$/)
      .first()
      .click()
  await chooseFile(
    p,
    zipSync({ 'project.json': strToU8(JSON.stringify(project)) }),
  )
  await expect(canvas(p)).toHaveAttribute('width', String(width))
  await expect(canvas(p)).toHaveAttribute('height', String(height))
  await isSaved(p)
}

// Remembers what the canvas shows, to find what is painted next.
export async function rememberPixels(p: Page) {
  await nextFrames(p)
  await canvas(p).evaluate((c: HTMLCanvasElement) =>
    Object.assign(window, {
      remembered: c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
        .data,
    }),
  )
}
// The middle and extent of everything painted since then, in document pixels. Null if
// nothing was.
export async function paintedSince(p: Page) {
  await nextFrames(p)
  return canvas(p).evaluate((c: HTMLCanvasElement) => {
    const { remembered } = window as unknown as {
      remembered: Uint8ClampedArray
    }
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    const box = { left: Infinity, top: Infinity, right: -1, bottom: -1 }
    let [weight, x, y] = [0, 0, 0]
    for (let i = 0; i < data.length; i += 4) {
      let change = 0
      for (let part = i; part < i + 4; part++)
        change += Math.abs(data[part] - remembered[part])
      if (!change) continue
      const [column, row] = [(i / 4) % c.width, Math.floor(i / 4 / c.width)]
      weight += change
      x += change * (column + 0.5)
      y += change * (row + 0.5)
      box.left = Math.min(box.left, column)
      box.right = Math.max(box.right, column)
      box.top = Math.min(box.top, row)
      box.bottom = Math.max(box.bottom, row)
    }
    return weight ? { x: x / weight, y: y / weight, ...box } : null
  })
}
