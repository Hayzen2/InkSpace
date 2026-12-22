// A project saved by this build must open in an older build and look the same there,
// and the other way round.
// Runs only when COMPAT_BASE_URL points at a running older build.
import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

type Layer = {
  id: string
  name: string
  visible: boolean
  opacity: number
  locked?: boolean
  blend?: string
  png: string
}

const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
const title = (p: Page, t: string) => p.getByTitle(t, { exact: true })
const canvas = (p: Page) => p.locator('.viewport canvas')

async function startDrawing(p: Page) {
  await p.goto('/')
  await button(p, 'Start drawing').click()
  await expect(p.getByText('Saved locally')).toBeVisible({ timeout: 15000 })
}

async function importProject(p: Page, data: Buffer, width: number) {
  await title(p, 'Studio menu').click()
  await button(p, 'Import project').click()
  await p.locator('input[type=file]').setInputFiles({
    name: 'project.inkproj',
    mimeType: 'application/zip',
    buffer: data,
  })
  await expect(canvas(p)).toHaveAttribute('width', String(width))
  await expect(p.getByText('Saved locally')).toBeVisible({ timeout: 15000 })
}

async function exportProject(p: Page) {
  await title(p, 'Export artwork').click()
  const download = p.waitForEvent('download')
  await button(p, 'Download .inkproj').click()
  const file = readFileSync(await (await download).path())
  await p.keyboard.press('Escape')
  return file
}

const layersOf = (file: Buffer): Layer[] =>
  JSON.parse(strFromU8(unzipSync(file)['project.json'])).layers

// The whole screen canvas, premultiplied, after the next frames.
async function composite(p: Page) {
  await p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
  return canvas(p).evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    const out: number[] = []
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3]
      out.push((d[i] * a) / 255, (d[i + 1] * a) / 255, (d[i + 2] * a) / 255, a)
    }
    return out
  })
}

// A project with every saved layer property, built in the page from rectangles.
async function source(p: Page) {
  const width = 160,
    height = 100
  const layers = [
    { name: 'Paper', fills: [[0, 0, 160, 100, 'rgb(240,230,210)']] },
    { name: 'Hidden', visible: false, fills: [[0, 0, 80, 100, 'rgb(0,0,0)']] },
    {
      name: 'Multiply',
      blend: 'multiply',
      opacity: 0.6,
      locked: true,
      fills: [[30, 20, 90, 60, 'rgba(60,120,200,0.8)']],
    },
    { name: 'Ink', fills: [] },
  ]
  const pngs = await p.evaluate(
    ({ width, height, layers }) =>
      layers.map((l) => {
        const c = document.createElement('canvas')
        c.width = width
        c.height = height
        const x = c.getContext('2d')!
        for (const [fx, fy, w, h, css] of l.fills as [
          number,
          number,
          number,
          number,
          string,
        ][]) {
          x.fillStyle = css
          x.fillRect(fx, fy, w, h)
        }
        return c.toDataURL('image/png')
      }),
    { width, height, layers },
  )
  const doc = {
    version: 1,
    id: crypto.randomUUID(),
    title: 'Compatibility',
    width,
    height,
    background: 'transparent',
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
  return Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(doc)) }))
}

for (const [from, to] of [
  ['this build', 'the older build'],
  ['the older build', 'this build'],
])
  test(`a project saved by ${from} opens in ${to} and looks the same`, async ({
    page,
    browser,
  }, info) => {
    const { viewport, locale, colorScheme, reducedMotion } = info.project.use
    const older = await browser.newContext({
      baseURL: process.env.COMPAT_BASE_URL,
      viewport,
      locale,
      colorScheme,
      reducedMotion,
    })
    const other = await older.newPage()
    const problems: string[] = []
    for (const tab of [page, other])
      tab.on('pageerror', (e) => problems.push(e.message))
    const [writer, reader] =
      from === 'this build' ? [page, other] : [other, page]

    // Import a project, draw on the top layer, save it.
    await startDrawing(writer)
    await importProject(writer, await source(writer), 160)
    const box = (await canvas(writer).boundingBox())!
    await writer.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3)
    await writer.mouse.down()
    await writer.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, {
      steps: 8,
    })
    await writer.mouse.up()
    await expect(writer.getByText('Saved locally')).toBeVisible({
      timeout: 15000,
    })
    const saved = await exportProject(writer)
    const written = await composite(writer)

    await startDrawing(reader)
    await importProject(reader, saved, 160)
    const opened = await composite(reader)
    let worst = 0
    for (let i = 0; i < written.length; i++)
      worst = Math.max(worst, Math.abs(written[i] - opened[i]))
    expect(worst).toBeLessThanOrEqual(2)
    // Every layer property survives a save by the reading build.
    const strip = (layers: Layer[]) => layers.map((l) => ({ ...l, png: '' }))
    expect(strip(layersOf(await exportProject(reader)))).toEqual(
      strip(layersOf(saved)),
    )
    expect(problems).toEqual([])
    await older.close()
  })
