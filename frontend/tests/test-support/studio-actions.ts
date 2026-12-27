// What a person does in the studio and the library, for specs about projects.
import { readFileSync } from 'node:fs'
import {
  expect,
  type Download,
  type Locator,
  type Page,
} from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'

export const button = (p: Page | Locator, name: string | RegExp) =>
  p.getByRole('button', { name, exact: true })
export const title = (p: Page, text: string) =>
  p.getByTitle(text, { exact: true })
export const canvas = (p: Page) => p.locator('.viewport canvas')
export const status = (p: Page) => p.locator('.status [role=status]')
export const dialog = (p: Page, name: string) =>
  p.getByRole('dialog', { name, exact: true })
export const card = (p: Page, name: string) =>
  p.getByRole('article').filter({ has: p.getByText(name, { exact: true }) })

export const isSaved = (p: Page) =>
  expect(status(p)).toHaveText('Saved locally', { timeout: 15000 })

export async function startDrawing(p: Page) {
  await p.goto('/')
  await button(p, 'Start drawing').click()
  await isSaved(p)
}

export async function draw(p: Page, y = 0.4, target = canvas(p)) {
  const box = (await target.boundingBox())!
  await p.mouse.move(box.x + box.width * 0.3, box.y + box.height * y)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * 0.6, box.y + box.height * y, {
    steps: 5,
  })
  await p.mouse.up()
}

export async function menu(p: Page, command: string) {
  await title(p, 'Studio menu').click()
  await button(dialog(p, 'Studio menu'), command).click()
}
export async function openLibrary(p: Page) {
  await p.goto('/')
  await p
    .getByRole('navigation')
    .first()
    .getByRole('button', { name: 'Library', exact: true })
    .click()
}
export async function openProject(p: Page, name: string) {
  await openLibrary(p)
  await card(p, name).getByRole('button').first().click()
  await expect(canvas(p)).toBeVisible()
  await isSaved(p)
}
export async function manage(p: Page, name: string) {
  await button(p, 'Options for ' + name).click()
  await expect(dialog(p, 'Project information')).toBeVisible()
}

// From the open project dialog.
export async function confirmDelete(p: Page) {
  await button(p, 'Delete').click()
  await button(p, 'Delete project').click()
}
export async function keepProject(p: Page) {
  await button(p, 'Keep project').click()
}

export async function chooseFile(
  p: Page,
  data: Uint8Array,
  name = 'a.inkproj',
) {
  await p.locator('input[type=file]').setInputFiles({
    name,
    mimeType: 'application/zip',
    buffer: Buffer.from(data),
  })
}

export const bytesOf = async (download: Download) =>
  readFileSync(await download.path())
export async function downloadFrom(p: Page, act: () => Promise<unknown>) {
  const download = p.waitForEvent('download')
  await act()
  return download
}

export interface ProjectFile {
  id: string
  title: string
  cloudId?: string
  dpi?: number
  background?: string
  width: number
  height: number
  layers: ({ id: string; name: string; png: string } & Record<
    string,
    unknown
  >)[]
}
export const contentOf = (file: Uint8Array | number[]): ProjectFile =>
  JSON.parse(strFromU8(unzipSync(new Uint8Array(file))['project.json']))

// Identifies what the screen canvas shows after the next frames.
export async function pixels(p: Page) {
  await p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
  return canvas(p).evaluate(async (c: HTMLCanvasElement) => {
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    const hash = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(hash)).join()
  })
}

// How many of the lines made by `draw` the canvas shows.
export function strokes(p: Page) {
  return canvas(p).evaluate((c: HTMLCanvasElement) => {
    const x = Math.round(c.width * 0.45)
    const { data } = c.getContext('2d')!.getImageData(x, 0, 1, c.height)
    let lines = 0
    for (let i = 4; i < data.length; i += 4)
      if (data[i] < 128 && data[i - 4] >= 128) lines++
    return lines
  })
}
