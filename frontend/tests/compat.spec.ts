// Opt-in: a project saved by this build must open in an older build and look the same there.
// Runs only with COMPAT_BASE_URL pointing at a running older build, for example the baseline
// built from c86eec7: COMPAT_BASE_URL=http://127.0.0.1:4175 npx playwright test tests/compat.spec.ts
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

test('a project saved by this build opens in the older build and looks the same', async ({
  page: p,
  browser,
}, info) => {
  const { viewport, locale, colorScheme, reducedMotion } = info.project.use
  // This build: import the project, draw on the top layer, save it.
  await startDrawing(p)
  await importProject(p, await source(p), 160)
  const box = (await canvas(p).boundingBox())!
  await p.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, {
    steps: 8,
  })
  await p.mouse.up()
  await expect(p.getByText('Saved locally')).toBeVisible({ timeout: 15000 })
  const saved = await exportProject(p)
  const ours = await composite(p)

  // The older build opens the saved file.
  const older = await browser.newContext({
    baseURL: process.env.COMPAT_BASE_URL,
    viewport,
    locale,
    colorScheme,
    reducedMotion,
  })
  const q = await older.newPage()
  const problems: string[] = []
  q.on('pageerror', (e) => problems.push(e.message))
  await startDrawing(q)
  await importProject(q, saved, 160)
  const theirs = await composite(q)
  let worst = 0
  for (let i = 0; i < ours.length; i++)
    worst = Math.max(worst, Math.abs(ours[i] - theirs[i]))
  expect(worst).toBeLessThanOrEqual(2)
  // Every layer property survives the older build's own save.
  const strip = (layers: Layer[]) => layers.map((l) => ({ ...l, png: '' }))
  expect(strip(layersOf(await exportProject(q)))).toEqual(
    strip(layersOf(saved)),
  )
  expect(problems).toEqual([])
  await older.close()
})
