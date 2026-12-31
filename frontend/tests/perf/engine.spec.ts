// Measures the drawing engine and checks only that each workload ran. Results go to
// PERF_OUT as JSON; summarize.mjs compares them across builds. Work is counted in
// a separate pass, because counting slows the page down and would spoil the times.
import { test, expect, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import os from 'node:os'
import {
  GiB,
  MiB,
  browserProcessBytes,
  counters,
  docBytes,
  guardHost,
  importWorkload,
  openStudio,
  record,
  type Mode,
  type Workload,
} from './workloads'

// The capacity workload never asks for more than this many estimated raster
// bytes, whatever the browser could take.
const CEILING = 1 * GiB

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
    // The box around a turned canvas does not tell where its pixels are.
    const clientOf = (p: { x: number; y: number }) => {
      const sheet = canvas.closest<HTMLElement>('.sheet')
      if (sheet) {
        const origin = sheet.parentElement!.getBoundingClientRect()
        const shown = new DOMMatrix(sheet.style.transform).transformPoint(p)
        return { x: origin.left + shown.x, y: origin.top + shown.y }
      }
      const r = canvas.getBoundingClientRect()
      return {
        x: r.left + (p.x * r.width) / canvas.width,
        y: r.top + (p.y * r.height) / canvas.height,
      }
    }
    const send = (type: string, i: number, n: number) => {
      const p = at(i, n)
      const place = clientOf(p)
      canvas.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          pressure: type === 'pointerup' ? 0 : 0.5,
          clientX: place.x,
          clientY: place.y,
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
      for (const { flag, turned } of [
        { flag: '1', turned: false },
        { flag: 'full', turned: false },
        { flag: '1', turned: true },
      ]) {
        // The same stroke, to show that drawing does not depend on the view.
        const id = turned ? `${name}-turned` : name
        test(`${id} ${mode} flag ${flag}`, async ({ page, browserName }) => {
          test.setTimeout(10 * 60000)
          // An import holds the starter document, the new layers, the
          // display and one decoded image at its peak.
          guardHost(
            `${id}-${mode}-flag${flag}`,
            browserName,
            docBytes(w) + 2 * w.width * w.height * 4,
          )
          await counters(page, mode, flag)
          await openStudio(page)
          await importWorkload(page, w)
          // The studio ignores a press until the import has ended.
          await expect(page.locator('main.studio')).toHaveAttribute(
            'aria-busy',
            'false',
          )
          if (turned)
            for (const key of ['r', 'r']) await page.keyboard.press(key)
          const result = await playStroke(page, w.opacityEdits)
          expect(result.intervals.length).toBeGreaterThan(500)
          expect(result.painted).toBe(true)
          const heap = await heapAfterGc(page)
          record(`${id}-${mode}-flag${flag}`, browserName, {
            workload: { name: id, ...w },
            mode,
            flag,
            heapAfterGcMb: heap,
            ...result,
          })
        })
      }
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

type Step = { label: string; width: number; height: number; count: number }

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
