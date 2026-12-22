// Opt-in performance and capacity workloads for the drawing engine.
// Run with PERF=1 (see playwright.config.ts); results are written as JSON to
// PERF_OUT (default test-results/perf), one file per workload, browser and
// run (PERF_RUN). These tests measure; they assert only that the workload
// ran. The numbers are compared across builds by summarize.mjs.
//
// Two passes per workload:
// - timing: frame intervals, long tasks, composite measures (when the build
//   publishes them) and stroke-end latency, with nothing wrapped;
// - counting: drawImage into the on-screen canvas and toDataURL are wrapped
//   to count composited pixels and image encodes. Wrapping costs time, so
//   these numbers never come from the timing pass.
import { test, expect, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const OUT = process.env.PERF_OUT || 'test-results/perf'
const RUN = process.env.PERF_RUN || '1'
const HARNESS_VERSION = 1
const MiB = 1024 * 1024
const GiB = 1024 * MiB
// The capacity workload never asks for more than this many estimated raster
// bytes, whatever the browser could take.
const CEILING = 1 * GiB

type Mode = 'timing' | 'counting'
type Workload = {
  width: number
  height: number
  layers: number
  // Fill every layer below the top one, so compositing has real work.
  fillBelow: boolean
}

function record(name: string, browser: string, data: object) {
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
function guardHost(name: string, browser: string, estimatedBytes: number) {
  const free = os.freemem()
  if (2 * estimatedBytes <= 0.5 * free) return
  const reason = `host memory: about ${((2 * estimatedBytes) / GiB).toFixed(2)} GiB needed, ${(free / GiB).toFixed(2)} GiB available`
  record(name, browser, { skipped: true, reason })
  test.skip(true, reason)
}
const docBytes = (w: { width: number; height: number; layers: number }) =>
  w.width * w.height * 4 * (w.layers + 1)

async function counters(page: Page, mode: Mode, flag?: string) {
  await page.addInitScript(
    ({ mode, flag }) => {
      if (flag) localStorage.setItem('inkspace:perf', flag)
      else localStorage.removeItem('inkspace:perf')
      const c = { compositedPixels: 0, displayDraws: 0, encodes: 0 }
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
    },
    { mode, flag },
  )
}

async function openStudio(page: Page) {
  await page.goto('/')
  await expect(page.getByText('Red Fuji')).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'New canvas', exact: true }).click()
  await page.getByRole('button', { name: 'Create canvas', exact: true }).click()
  await expect(page.locator('canvas')).toHaveAttribute('width', '1280')
}

// Builds the workload as a project file inside the page (so layer PNGs are
// real browser encodes) and imports it through the normal import dialog.
async function importWorkload(page: Page, w: Workload) {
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

// Plays a fixed 600-sample stroke, one pointer event per animation frame,
// and measures frame pacing, long tasks, composite measures and the time
// from pointer up to the frame after the next paint.
async function playStroke(page: Page, opacityEdits = 0) {
  return page.evaluate(async (opacityEdits) => {
    const frame = () => new Promise<number>((r) => requestAnimationFrame(r))
    // Events go to the canvas itself and bubble to the viewport's handlers,
    // because the input code ignores a pointer-down on anything else.
    const canvas = document.querySelector(
      '.viewport canvas',
    ) as HTMLCanvasElement
    const counts = (window as unknown as { perfCounts: Record<string, number> })
      .perfCounts
    const start = { ...counts }
    const longTasks: { start: number; duration: number }[] = []
    let observer: PerformanceObserver | undefined
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      observer = new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          longTasks.push({ start: e.startTime, duration: e.duration })
      })
      observer.observe({ type: 'longtask' })
    }
    const at = (i: number, n: number) => {
      const t = i / (n - 1)
      return {
        x: canvas.width * (0.15 + 0.7 * t),
        y: canvas.height * (0.5 + 0.25 * Math.sin(t * Math.PI * 6)),
      }
    }
    const send = (type: string, i: number, n: number) => {
      const p = at(i, n)
      const r = canvas.getBoundingClientRect()
      canvas.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          pressure: type === 'pointerup' ? 0 : 0.5,
          clientX: r.left + (p.x * r.width) / canvas.width,
          clientY: r.top + (p.y * r.height) / canvas.height,
        }),
      )
    }
    performance.clearMeasures('inkspace:composite')
    const samples = 600
    const frames: number[] = []
    const strokeStart = performance.now()
    send('pointerdown', 0, samples)
    for (let i = 1; i < samples; i++) {
      frames.push(await frame())
      send('pointermove', i, samples)
    }
    const up = performance.now()
    send('pointerup', samples - 1, samples)
    await frame()
    await frame()
    const strokeEndMs = performance.now() - up
    const strokeEnd = performance.now()
    // Proves the stroke reached the canvas: counts non-white pixels on a
    // small off-screen copy (off-screen draws are not counted as work).
    const probe = document.createElement('canvas')
    probe.width = probe.height = 256
    const pctx = probe.getContext('2d')!
    pctx.drawImage(canvas, 0, 0, 256, 256)
    const pd = pctx.getImageData(0, 0, 256, 256).data
    let paintedPixels = 0
    for (let i = 0; i < pd.length; i += 4)
      if (pd[i] < 250 || pd[i + 1] < 250 || pd[i + 2] < 250) paintedPixels++
    probe.width = probe.height = 0
    const painted = paintedPixels > 0
    // Opacity edits fire in bursts, as dragging the slider does.
    const slider = document.querySelector(
      'input[type=range]',
    ) as HTMLInputElement | null
    for (let i = 0; i < opacityEdits && slider; i++) {
      slider.value = String(100 - (i % 10) * 7)
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      if (i % 3 === 2) frames.push(await frame())
    }
    await frame()
    await new Promise((r) => setTimeout(r, 200))
    observer?.disconnect()
    const composites = performance
      .getEntriesByName('inkspace:composite')
      .map((e) => ({ start: e.startTime, duration: e.duration }))
    const intervals = frames.slice(1).map((t, i) => t - frames[i])
    // Busy time is the length of the union of long tasks and composites,
    // because a composite usually runs inside a long task.
    const spans = [...longTasks, ...composites]
      .filter(
        (s) => s.start + s.duration >= strokeStart && s.start <= strokeEnd,
      )
      .map((s) => [s.start, s.start + s.duration])
      .sort((a, b) => a[0] - b[0])
    let busyUnionMs = 0
    let cur: number[] | null = null
    for (const s of spans) {
      if (!cur || s[0] > cur[1]) {
        if (cur) busyUnionMs += cur[1] - cur[0]
        cur = [...s]
      } else cur[1] = Math.max(cur[1], s[1])
    }
    if (cur) busyUnionMs += cur[1] - cur[0]
    return {
      painted,
      paintedPixels,
      intervals,
      longTaskMs: longTasks.reduce((a, t) => a + t.duration, 0),
      longTaskCount: longTasks.length,
      longTaskSupported: !!observer,
      composites: composites.map((c) => c.duration),
      compositeMs: composites.reduce((a, c) => a + c.duration, 0),
      busyUnionMs,
      strokeEndMs,
      compositedPixels: counts.compositedPixels - start.compositedPixels,
      displayDraws: counts.displayDraws - start.displayDraws,
      encodes: counts.encodes - start.encodes,
      stats: performance
        .getEntriesByName('inkspace:stats')
        .map((e) => (e as PerformanceMark).detail),
    }
  }, opacityEdits)
}

async function heapAfterGc(page: Page) {
  if (page.context().browser()?.browserType().name() !== 'chromium') return null
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('Performance.enable')
  const { metrics } = await cdp.send('Performance.getMetrics')
  await cdp.detach()
  const used = metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0
  return +(used / MiB).toFixed(2)
}

const strokeWorkloads: Record<string, Workload & { opacityEdits: number }> = {
  W1: {
    width: 1280,
    height: 800,
    layers: 1,
    fillBelow: false,
    opacityEdits: 0,
  },
  W2: {
    width: 2560,
    height: 1440,
    layers: 4,
    fillBelow: true,
    opacityEdits: 0,
  },
  W3: {
    width: 4096,
    height: 4096,
    layers: 8,
    fillBelow: true,
    opacityEdits: 30,
  },
}

test.describe('stroke workloads', () => {
  test.describe.configure({ mode: 'serial' })
  for (const [name, w] of Object.entries(strokeWorkloads))
    for (const mode of ['timing', 'counting'] as Mode[])
      // Forced full frames give the same-build reference for the rendering
      // work saved by redrawing only changed regions.
      for (const flag of ['1', 'full'])
        test(`${name} ${mode} flag ${flag}`, async ({ page, browserName }) => {
          test.setTimeout(10 * 60000)
          // An import holds the starter document, the new layers, the
          // display and one decoded image at its peak.
          guardHost(
            `${name}-${mode}-flag${flag}`,
            browserName,
            docBytes(w) + 2 * w.width * w.height * 4,
          )
          await counters(page, mode, flag)
          await openStudio(page)
          await importWorkload(page, w)
          const result = await playStroke(page, w.opacityEdits)
          expect(result.intervals.length).toBeGreaterThan(500)
          expect(result.painted).toBe(true)
          const heap = await heapAfterGc(page)
          record(`${name}-${mode}-flag${flag}`, browserName, {
            workload: { name, ...w },
            mode,
            flag,
            heapAfterGcMb: heap,
            ...result,
          })
        })
})

test('W4 repeated opens, failed opens and reload', async ({
  page,
  browserName,
}) => {
  test.setTimeout(15 * 60000)
  // The largest cycle replaces a 4096² four-layer document with another one.
  guardHost(
    'W4',
    browserName,
    2 * docBytes({ width: 4096, height: 4096, layers: 4 }),
  )
  await counters(page, 'timing')
  await openStudio(page)
  const heap: { cycle: number; mb: number | null }[] = []
  const sizes = [
    [1280, 800],
    [2048, 2048],
    [4096, 4096],
  ]
  for (let i = 0; i < 25; i++) {
    const [width, height] = sizes[i % sizes.length]
    await importWorkload(page, {
      width,
      height,
      layers: 1 + (i % 4),
      fillBelow: true,
    })
    if (i === 4 || i === 24)
      heap.push({ cycle: i + 1, mb: await heapAfterGc(page) })
  }
  const failures: string[] = []
  for (let i = 0; i < 10; i++) {
    // Alternate a broken archive and a project with an undecodable layer.
    const buffer =
      i % 2
        ? Buffer.from('not a zip archive')
        : Buffer.from(
            zipSync({
              'project.json': strToU8(
                JSON.stringify({
                  version: 1,
                  id: crypto.randomUUID(),
                  title: 'Broken',
                  width: 64,
                  height: 64,
                  layers: [
                    {
                      id: 'a',
                      name: 'A',
                      visible: true,
                      opacity: 1,
                      png: 'data:image/png;base64,AAAA',
                    },
                  ],
                }),
              ),
            }),
          )
    await page.getByTitle('Studio menu', { exact: true }).click()
    await page
      .getByRole('button', { name: 'Import project', exact: true })
      .click()
    await page.locator('input[type=file]').setInputFiles({
      name: 'bad.inkproj',
      mimeType: 'application/zip',
      buffer,
    })
    const notice = page.locator('.notice, [role=status], [role=alert]').first()
    await page.waitForTimeout(300)
    failures.push((await notice.textContent().catch(() => '')) ?? '')
    await page.keyboard.press('Escape')
  }
  heap.push({ cycle: 35, mb: await heapAfterGc(page) })
  await page.reload()
  await expect(page.getByText('Red Fuji')).toBeVisible({ timeout: 30000 })
  heap.push({ cycle: 36, mb: await heapAfterGc(page) })
  record('W4', browserName, { heap, failures })
})

// ---- Capacity (W5) -------------------------------------------------------

type Step = { label: string; width: number; height: number; count: number }

// Sums the memory of the browser processes Playwright launched. On Windows
// they are the processes whose executable lives in the ms-playwright folder.
// Elsewhere this returns null and the host's used memory is used instead.
function browserProcessBytes(): { workingSet: number; private: number } | null {
  if (process.platform !== 'win32') return null
  try {
    const out = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        "$p = Get-Process | Where-Object { $_.Path -like '*ms-playwright*' }; " +
          "'{0} {1}' -f ($p | Measure-Object WorkingSet64 -Sum).Sum, ($p | Measure-Object PrivateMemorySize64 -Sum).Sum",
      ],
      { encoding: 'utf8' },
    ).trim()
    const [ws, pv] = out.split(/\s+/).map(Number)
    return { workingSet: ws || 0, private: pv || 0 }
  } catch {
    return null
  }
}
const hostUsed = () => os.totalmem() - os.freemem()

// Keeps at least a quarter of the host's memory, and never less than 2 GiB,
// free after a step, assuming the step costs `ratio` times its estimate.
function floorCheck(stepBytes: number, ratio: number) {
  const floor = Math.max(0.25 * os.totalmem(), 2 * GiB)
  const free = os.freemem()
  const after = free - stepBytes * Math.max(2, ratio)
  return { ok: after >= floor, free, floor, expectedAfter: after }
}

test('W5 bounded capacity', async ({ page, browserName }) => {
  test.setTimeout(15 * 60000)
  await page.goto('/')
  await expect(page.getByText('Red Fuji')).toBeVisible({ timeout: 30000 })
  const documents: Step[] = [
    { label: '1280x800x4', width: 1280, height: 800, count: 5 },
    { label: '2560x1440x8', width: 2560, height: 1440, count: 9 },
    { label: '4096x4096x4', width: 4096, height: 4096, count: 5 },
    { label: '4096x4096x8', width: 4096, height: 4096, count: 9 },
    { label: '4096x4096x12', width: 4096, height: 4096, count: 13 },
  ]
  const steps: object[] = []
  let ratio = 2
  let stopped: string | null = null

  // Allocates `count` canvases like the engine does (context, full fill as a
  // decoded layer would have, far-corner probe) and keeps them on window.
  const allocate = (s: { width: number; height: number; count: number }) =>
    page.evaluate((s) => {
      const keep = ((
        window as unknown as { perfKeep?: HTMLCanvasElement[] }
      ).perfKeep ??= [])
      const t0 = performance.now()
      for (let i = 0; i < s.count; i++) {
        const c = document.createElement('canvas')
        c.width = s.width
        c.height = s.height
        const ctx = c.getContext('2d')
        if (!ctx || c.width !== s.width || c.height !== s.height)
          return { ok: false, probe: false, at: i, ms: performance.now() - t0 }
        ctx.fillStyle = 'rgba(40, 80, 160, 0.6)'
        ctx.fillRect(0, 0, s.width, s.height)
        ctx.fillStyle = 'rgb(255, 0, 0)'
        ctx.fillRect(s.width - 1, s.height - 1, 1, 1)
        const px = ctx.getImageData(s.width - 1, s.height - 1, 1, 1).data
        keep.push(c)
        if (px[0] !== 255 || px[3] !== 255)
          return { ok: true, probe: false, at: i, ms: performance.now() - t0 }
      }
      return { ok: true, probe: true, at: s.count, ms: performance.now() - t0 }
    }, s)
  const releaseAll = () =>
    page.evaluate(() => {
      const w = window as unknown as { perfKeep?: HTMLCanvasElement[] }
      for (const c of w.perfKeep ?? []) c.width = c.height = 0
      w.perfKeep = []
    })
  const settle = () => page.waitForTimeout(800)

  const measureStep = async (
    label: string,
    s: { width: number; height: number; count: number },
    totalEstimated: number,
  ) => {
    const stepBytes = s.width * s.height * 4 * s.count
    const check = floorCheck(stepBytes, ratio)
    if (!check.ok) {
      stopped = `host safety floor before ${label}: ${(check.free / GiB).toFixed(2)} GiB free, floor ${(check.floor / GiB).toFixed(2)} GiB, step needs about ${((stepBytes * Math.max(2, ratio)) / GiB).toFixed(2)} GiB`
      return false
    }
    const beforeProc = browserProcessBytes()
    const beforeHost = hostUsed()
    let result: Awaited<ReturnType<typeof allocate>> | null = null
    let crashed = false
    try {
      result = await allocate(s)
    } catch (e) {
      crashed = true
      stopped = `page failed during ${label}: ${(e as Error).message}`
    }
    await settle().catch(() => {})
    const afterProc = browserProcessBytes()
    const afterHost = hostUsed()
    const procGrowth =
      beforeProc && afterProc ? afterProc.private - beforeProc.private : null
    const hostGrowth = afterHost - beforeHost
    const measured = Math.max(procGrowth ?? 0, hostGrowth)
    const stepRatio = measured / stepBytes
    if (stepRatio > ratio) ratio = stepRatio
    const safe = !crashed && !!result?.ok && !!result?.probe
    steps.push({
      label,
      estimatedBytes: stepBytes,
      totalEstimatedBytes: totalEstimated,
      allocOk: !!result?.ok,
      probeOk: !!result?.probe,
      allocatedCount: result?.at ?? 0,
      allocMs: result?.ms ?? null,
      processPrivateGrowth: procGrowth,
      processWorkingSetAfter: afterProc?.workingSet ?? null,
      hostUsedGrowth: hostGrowth,
      measuredBytes: measured,
      ratio: +stepRatio.toFixed(3),
      crashed,
      freeBefore: check.free,
      safe,
    })
    if (!safe && !stopped) stopped = `allocation or probe failed at ${label}`
    return safe
  }

  // Representative documents, one at a time; each includes the display.
  for (const d of documents) {
    const bytes = d.width * d.height * 4 * d.count
    if (bytes > CEILING) {
      steps.push({ label: d.label, skipped: 'above the evaluation ceiling' })
      continue
    }
    const ok = await measureStep(d.label, d, bytes)
    await releaseAll().catch(() => {})
    await settle()
    if (!ok) break
  }
  // Then 2048² rasters in 128 MiB steps up to the ceiling.
  if (!stopped) {
    let total = 0
    const perStep = { width: 2048, height: 2048, count: 8 }
    while (total + 128 * MiB <= CEILING) {
      total += 128 * MiB
      const ok = await measureStep(
        `fill ${(total / MiB).toFixed(0)} MiB`,
        perStep,
        total,
      )
      if (!ok) break
    }
    await releaseAll().catch(() => {})
  }
  const safeTotals = (
    steps as { safe?: boolean; totalEstimatedBytes?: number }[]
  )
    .filter((s) => s.safe)
    .map((s) => s.totalEstimatedBytes ?? 0)
  record('W5', browserName, {
    ceiling: CEILING,
    steps,
    stopped,
    largestSafeBytes: safeTotals.length ? Math.max(...safeTotals) : 0,
    maxRatio: +ratio.toFixed(3),
  })
})
