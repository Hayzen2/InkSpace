// Workloads and records that the performance specs share.
import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const OUT = process.env.PERF_OUT || 'test-results/perf'
const RUN = process.env.PERF_RUN || '1'
const HARNESS_VERSION = 1
export const MiB = 1024 * 1024
export const GiB = 1024 * MiB
export type Mode = 'timing' | 'counting'
export type Workload = {
  width: number
  height: number
  layers: number
  // Fill every layer below the top one, so compositing has real work.
  fillBelow: boolean
}

export function record(name: string, browser: string, data: object) {
  fs.mkdirSync(OUT, { recursive: true })
  const file = path.join(OUT, `${browser}-${name}-run${RUN}.json`)
  const env = {
    harness: HARNESS_VERSION,
    run: RUN,
    browser,
    when: new Date().toISOString(),
    platform: `${os.platform()} ${os.release()}`,
    cpu: os.cpus()[0]?.model,
    cores: os.cpus().length,
    totalMemGiB: +(os.totalmem() / GiB).toFixed(2),
    freeMemGiBAtWrite: +(os.freemem() / GiB).toFixed(2),
  }
  fs.writeFileSync(file, JSON.stringify({ env, ...data }, null, 2))
}

// Skips a workload when it could push the host into heavy paging: the
// workload's real memory is assumed to be up to twice its estimated raster
// bytes, and that must fit in half of the memory available right now. The
// skip is recorded, so a missing number is never mistaken for a pass.
export function guardHost(
  name: string,
  browser: string,
  estimatedBytes: number,
) {
  const free = os.freemem()
  if (2 * estimatedBytes <= 0.5 * free) return
  const reason = `host memory: about ${((2 * estimatedBytes) / GiB).toFixed(2)} GiB needed, ${(free / GiB).toFixed(2)} GiB available`
  record(name, browser, { skipped: true, reason })
  test.skip(true, reason)
}
export const docBytes = (w: {
  width: number
  height: number
  layers: number
}) => w.width * w.height * 4 * (w.layers + 1)

export async function counters(page: Page, mode: Mode, flag?: string) {
  await page.addInitScript(
    ({ mode, flag }) => {
      if (flag) localStorage.setItem('inkspace:perf', flag)
      else localStorage.removeItem('inkspace:perf')
      const c = {
        compositedPixels: 0,
        displayDraws: 0,
        encodes: 0,
        pixelReads: 0,
        writes: 0,
      }
      Object.assign(window, { perfCounts: c })
      if (mode !== 'counting') return
      const draw = CanvasRenderingContext2D.prototype.drawImage
      CanvasRenderingContext2D.prototype.drawImage = function (
        this: CanvasRenderingContext2D,
        ...a: unknown[]
      ) {
        if (this.canvas.isConnected) {
          const n = a.length
          const img = a[0] as { width: number; height: number }
          const area =
            n >= 9
              ? (a[7] as number) * (a[8] as number)
              : n >= 5
                ? (a[3] as number) * (a[4] as number)
                : img.width * img.height
          c.compositedPixels += Math.abs(area)
          c.displayDraws++
        }
        return (draw as (...x: unknown[]) => void).apply(this, a)
      } as typeof draw
      const encode = HTMLCanvasElement.prototype.toDataURL
      HTMLCanvasElement.prototype.toDataURL = function (
        this: HTMLCanvasElement,
        ...a: unknown[]
      ) {
        c.encodes++
        return (encode as (...x: unknown[]) => string).apply(this, a)
      } as typeof encode
      const toBlob = HTMLCanvasElement.prototype.toBlob
      HTMLCanvasElement.prototype.toBlob = function (
        this: HTMLCanvasElement,
        ...a
      ) {
        c.encodes++
        return toBlob.apply(this, a)
      }
      const read = CanvasRenderingContext2D.prototype.getImageData
      CanvasRenderingContext2D.prototype.getImageData = function (
        this: CanvasRenderingContext2D,
        ...a: unknown[]
      ) {
        c.pixelReads++
        return (read as (...x: unknown[]) => ImageData).apply(this, a)
      } as typeof read
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a) {
        c.writes++
        return put.apply(this, a)
      }
    },
    { mode, flag },
  )
}

export async function openStudio(page: Page) {
  await page.goto('/')
  await expect(page.getByText('Red Fuji')).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'New canvas', exact: true }).click()
  await page.getByRole('button', { name: 'Create canvas', exact: true }).click()
  await expect(page.locator('canvas')).toHaveAttribute('width', '1280')
}

// Builds the workload as a project file inside the page (so layer PNGs are
// real browser encodes) and imports it through the normal import dialog.
export async function importWorkload(page: Page, w: Workload) {
  const pngs = await page.evaluate((w) => {
    const out: string[] = []
    for (let i = 0; i < w.layers; i++) {
      if (i === w.layers - 1 || !w.fillBelow) {
        out.push('')
        continue
      }
      const c = document.createElement('canvas')
      c.width = w.width
      c.height = w.height
      const ctx = c.getContext('2d')!
      ctx.fillStyle = `hsla(${(i * 67) % 360}, 70%, 50%, 0.6)`
      ctx.fillRect(0, 0, w.width, w.height)
      out.push(c.toDataURL('image/png'))
      c.width = c.height = 0
    }
    return out
  }, w)
  const doc = {
    version: 1,
    id: crypto.randomUUID(),
    title: `Perf ${w.width}x${w.height}x${w.layers}`,
    width: w.width,
    height: w.height,
    dpi: 96,
    background: '#ffffff',
    layers: pngs.map((png, i) => ({
      id: crypto.randomUUID(),
      name: `Layer ${i + 1}`,
      visible: true,
      opacity: 1,
      png,
    })),
  }
  const buffer = Buffer.from(
    zipSync({ 'project.json': strToU8(JSON.stringify(doc)) }),
  )
  await page.getByTitle('Studio menu', { exact: true }).click()
  await page
    .getByRole('button', { name: 'Import project', exact: true })
    .click()
  await page.locator('input[type=file]').setInputFiles({
    name: 'perf.inkproj',
    mimeType: 'application/zip',
    buffer,
  })
  await expect(page.locator('canvas')).toHaveAttribute(
    'width',
    String(w.width),
    { timeout: 60000 },
  )
  await expect(page.getByText('Saved locally')).toBeVisible({ timeout: 60000 })
}

// Sums the memory of the browser processes Playwright launched. On Windows
// they are the processes whose executable lives in the ms-playwright folder.
// Elsewhere this returns null and the host's used memory is used instead.
const PROCESS_MEMORY =
  "$p = Get-Process | Where-Object { $_.Path -like '*ms-playwright*' }; " +
  "'{0} {1}' -f ($p | Measure-Object WorkingSet64 -Sum).Sum, ($p | Measure-Object PrivateMemorySize64 -Sum).Sum"
export type ProcessBytes = { workingSet: number; private: number }

function parseProcessBytes(line: string): ProcessBytes {
  const [workingSet, reserved] = line.trim().split(/\s+/).map(Number)
  return { workingSet: workingSet || 0, private: reserved || 0 }
}

export function browserProcessBytes(): ProcessBytes | null {
  if (process.platform !== 'win32') return null
  try {
    return parseProcessBytes(
      execFileSync('powershell', ['-NoProfile', '-Command', PROCESS_MEMORY], {
        encoding: 'utf8',
      }),
    )
  } catch {
    return null
  }
}

// The same figure many times. One shell stays open, because starting it takes longer
// than what is measured between two readings.
export function processMemoryReader() {
  if (process.platform !== 'win32')
    return { read: async () => null, close() {} }
  const shell = spawn('powershell', [
    '-NoProfile',
    '-Command',
    `while ($null -ne [Console]::In.ReadLine()) { ${PROCESS_MEMORY} }`,
  ])
  shell.stdout.setEncoding('utf8')
  const failed = new Promise<never>((_, reject) => shell.once('error', reject))
  // Read by nobody yet when starting fails, which is no error of its own.
  failed.catch(() => {})
  return {
    read() {
      const answer = new Promise<ProcessBytes | null>((resolve) =>
        shell.stdout.once('data', (line: string) =>
          resolve(parseProcessBytes(line)),
        ),
      )
      shell.stdin.write('next\n')
      return Promise.race([answer, failed])
    },
    close: () => void shell.kill(),
  }
}

const middle = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2
}
// Whether memory stopped growing over repeated rounds. Freed memory that a browser
// keeps for reuse is no leak, so only the later rounds are compared, and one operation
// may be on top of them.
export function isBounded(rounds: number[], highestOfOneRound: number) {
  const early =
    rounds.length > 50 ? rounds.slice(100, 110) : rounds.slice(10, 20)
  const from = middle(early)
  const growth = middle(rounds.slice(-10)) - from
  return growth <= Math.max(0.1 * from, highestOfOneRound)
}
