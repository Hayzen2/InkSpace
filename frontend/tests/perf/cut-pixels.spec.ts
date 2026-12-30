// Compares ways to keep the pixels that a smaller canvas cuts off, so that undo can put
// them back exactly. Nothing here uses the code of the app, except to paint with its
// real brushes. Results go to PERF_OUT as JSON.
import { expect, test, type Page } from '@playwright/test'
import { button, canvas, isSaved, title } from '../test-support/studio-actions'
import {
  CANDIDATES,
  installCutLab,
  type Area,
  type Candidate,
  type Fault,
} from './cut-pixel-candidates'
import {
  GiB,
  guardHost,
  isBounded,
  processMemoryReader,
  record,
  type ProcessBytes,
} from './workloads'

type Size = { width: number; height: number }
// A window lets the browser use the graphics card.
const headed = () =>
  test.info().project.use.headless === false ? '-headed' : ''
// No measurement may fill the memory of the machine.
const MOST_GROWTH = GiB
const CHECKED_ROUNDS = [1, 12, 50]

// Four fifths of each side stay, and something is cut on every side.
const smaller = ({ width, height }: Size): Area => ({
  x: Math.floor(width / 10),
  y: Math.floor(height / 10),
  width: Math.max(1, Math.round(width * 0.8)),
  height: Math.max(1, Math.round(height * 0.8)),
})

test.beforeEach(({ page }) => page.addInitScript(installCutLab))

// What the browser says about its graphics, to read the times with.
const rendererOf = (page: Page) =>
  page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    if (!gl) return 'unknown'
    return String(
      gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ||
        'unknown',
    )
  })

// Differing bytes after the given numbers of rounds, and whether the counted bytes were
// the same after every round. The first canvas of the page is used, or random pixels.
const roundTrip = (
  page: Page,
  input: {
    candidate: Candidate
    rounds: number[]
    source: 'screen' | { size: Size; kind: string }
    bounds?: Area
    fault?: Fault
  },
) =>
  page.evaluate(async ({ candidate, rounds, source, bounds, fault }) => {
    const lab = window.cutLab
    const start = lab.counted()
    let surface =
      source === 'screen'
        ? lab.copy(
            document.querySelector<HTMLCanvasElement>('.viewport canvas')!,
          )
        : lab.random(source.size, source.kind as 'opaque')
    const wanted = lab.bytesOf(surface)
    const area = bounds ?? {
      x: Math.floor(surface.width / 10),
      y: Math.floor(surface.height / 10),
      width: Math.round(surface.width * 0.8),
      height: Math.round(surface.height * 0.8),
    }
    const level = lab.counted()
    const differences: Record<number, number> = {}
    let steady = true
    for (let round = 1; round <= Math.max(...rounds); round++) {
      surface = await lab.round(candidate, surface, area, fault)
      steady &&= lab.counted() === level
      if (!rounds.includes(round)) continue
      const now = lab.bytesOf(surface)
      let count = 0
      for (let i = 0; i < now.length; i++) if (now[i] !== wanted[i]) count++
      differences[round] = count
    }
    lab.release(surface)
    let opacities = 0
    const seen = new Set<number>()
    for (let i = 3; i < wanted.length; i += 4) seen.add(wanted[i])
    opacities = seen.size
    return {
      differences,
      steady: steady && lab.counted() === start,
      bytes: wanted.length,
      opacities,
    }
  }, input)

test('pixels after cutting and restoring', async ({ page, browserName }) => {
  test.setTimeout(10 * 60000)
  await page.goto('/')
  const results: Record<string, object> = {}
  for (const candidate of CANDIDATES)
    for (const size of [
      { width: 401, height: 303 },
      { width: 64, height: 1 },
    ])
      for (const kind of ['opaque', 'translucent', 'transparent']) {
        const result = await roundTrip(page, {
          candidate,
          rounds: CHECKED_ROUNDS,
          source: { size, kind },
          bounds: smaller(size),
        })
        results[`${candidate} ${size.width}x${size.height} ${kind}`] = result
        expect(result.steady).toBe(true)
        if (kind === 'translucent' && size.width === 401)
          expect(result.opacities).toBe(256)
      }
  record(`cut-exact${headed()}`, browserName, {
    renderer: await rendererOf(page),
    results,
  })
})

test('the comparison finds a wrong byte and a missing release', async ({
  page,
}) => {
  await page.goto('/')
  const input = {
    candidate: 'canvas' as const,
    rounds: [1],
    source: { size: { width: 401, height: 303 }, kind: 'opaque' },
  }
  const good = await roundTrip(page, input)
  expect(good).toMatchObject({ differences: { 1: 0 }, steady: true })
  const changed = await roundTrip(page, {
    ...input,
    fault: { changedByte: true },
  })
  expect(changed.differences[1]).toBe(1)
  const leaking = await roundTrip(page, {
    ...input,
    rounds: [50],
    fault: { forgottenRelease: true },
  })
  expect(leaking.steady).toBe(false)
})

async function strokeAcross(page: Page, from: number[], to: number[]) {
  const box = (await canvas(page).boundingBox())!
  const at = ([x, y]: number[]) =>
    [box.x + box.width * x, box.y + box.height * y] as const
  await page.mouse.move(...at(from))
  await page.mouse.down()
  await page.mouse.move(...at(to), { steps: 12 })
  await page.mouse.up()
}

test('pixels of real strokes', async ({ page, browserName }) => {
  test.setTimeout(5 * 60000)
  await page.goto('/')
  await button(page, 'New canvas').first().click()
  await page.getByLabel('Width', { exact: true }).fill('601')
  await page.getByLabel('Height', { exact: true }).fill('403')
  await button(page, 'Transparent').click()
  await button(page, 'Create canvas').click()
  await expect(canvas(page)).toHaveAttribute('width', '601')
  await isSaved(page)
  // The Rust brush loads after the page.
  const isRust = await page.evaluate(async () => {
    const answer = await fetch('/wasm/ink_brush.js')
    return (answer.headers.get('content-type') ?? '').includes('javascript')
  })
  const brush = isRust ? 'Rust / WASM' : 'Canvas 2D'
  await expect(page.locator('.status')).toContainText(brush)
  const opacity = page.getByRole('slider', { name: 'Opacity' }).first()
  // Hard, soft, faint and erasing strokes, to all four edges.
  await strokeAcross(page, [0.01, 0.1], [0.99, 0.9])
  await opacity.fill('7')
  await strokeAcross(page, [0.01, 0.9], [0.99, 0.1])
  await opacity.fill('40')
  await title(page, 'pencil').click()
  await strokeAcross(page, [0.02, 0.5], [0.98, 0.5])
  await title(page, 'airbrush').click()
  await strokeAcross(page, [0.5, 0.02], [0.5, 0.98])
  await opacity.fill('55')
  await title(page, 'eraser').click()
  await strokeAcross(page, [0.02, 0.3], [0.98, 0.6])
  await isSaved(page)
  const results: Record<string, object> = {}
  for (const candidate of CANDIDATES) {
    const result = await roundTrip(page, {
      candidate,
      rounds: CHECKED_ROUNDS,
      source: 'screen',
    })
    expect(result.steady).toBe(true)
    expect(result.opacities).toBeGreaterThan(20)
    results[candidate] = result
  }
  record(`cut-strokes-${isRust ? 'rust' : 'canvas'}${headed()}`, browserName, {
    brush,
    renderer: await rendererOf(page),
    results,
  })
})

// Median values come from five runs of this file, each after one unmeasured round.
const TIMED = [
  { name: 'W1', width: 1280, height: 800, layers: 3 },
  { name: 'W2', width: 2560, height: 1440, layers: 4 },
  { name: 'WA', width: 2480, height: 3508, layers: 5 },
  { name: 'WL', width: 4096, height: 4096, layers: 4 },
]

const timeOperation = (
  page: Page,
  input: { candidate: Candidate; size: Size; layers: number; bounds: Area },
) =>
  page.evaluate(async ({ candidate, size, layers, bounds }) => {
    const lab = window.cutLab
    type Surface = ReturnType<typeof lab.surface>
    type Kept = Awaited<ReturnType<typeof lab.keep>>
    const frame = () => new Promise<number>((r) => requestAnimationFrame(r))
    // Browsers put off drawing until something is read.
    const settle = ({ ctx }: Surface) => ctx.getImageData(0, 0, 1, 1)
    const release = (all: Surface[]) => all.forEach(lab.release)
    const show = (layers: Surface[], size: Size) => {
      const display = lab.surface(size)
      display.ctx.fillStyle = '#ffffff'
      display.ctx.fillRect(0, 0, size.width, size.height)
      for (const { canvas } of layers) display.ctx.drawImage(canvas, 0, 0)
      settle(display)
      return display
    }
    type Size = { width: number; height: number }

    const start = lab.counted()
    let document_ = Array.from({ length: layers }, (_, i) =>
      lab.drawing(size, i + 1),
    )
    let display = show(document_, size)
    window.document.body.append(display.canvas)
    display.canvas.style.cssText =
      'position:fixed;inset:0;width:200px;z-index:9'
    const strips = lab.strips(size, bounds)

    let longest = 0
    let last = 0
    let watching = false
    const tasks: number[] = []
    const observer = PerformanceObserver.supportedEntryTypes.includes(
      'longtask',
    )
      ? new PerformanceObserver((list) =>
          list.getEntries().forEach(({ duration }) => tasks.push(duration)),
        )
      : null
    observer?.observe({ type: 'longtask' })
    async function watch() {
      watching = true
      longest = 0
      last = await frame()
      void (async () => {
        while (watching) {
          const now = await frame()
          longest = Math.max(longest, now - last)
          last = now
        }
      })()
    }

    // Ends with the first frame that shows the new canvas.
    async function change(
      work: () => Promise<{ next: Surface[]; size: Size }>,
      after: () => void,
    ) {
      await watch()
      tasks.length = 0
      const begin = performance.now()
      const { next, size } = await work()
      const nextDisplay = show(next, size)
      nextDisplay.canvas.style.cssText = display.canvas.style.cssText
      display.canvas.replaceWith(nextDisplay.canvas)
      release([...document_, display])
      document_ = next
      display = nextDisplay
      after()
      await frame()
      await frame()
      const ms = performance.now() - begin
      watching = false
      await frame()
      return { ms, longest, longestTask: Math.max(0, ...tasks) }
    }

    async function pass() {
      lab.resetHighest()
      const before = lab.counted()
      let takeMs = 0
      const kept: Kept[] = []
      const crop = await change(
        async () => {
          const begin = performance.now()
          for (const layer of document_)
            for (const strip of strips)
              kept.push(await lab.keep(candidate, layer, strip))
          takeMs = performance.now() - begin
          const next = document_.map((layer) => {
            const made = lab.surface(bounds)
            made.ctx.drawImage(layer.canvas, -bounds.x, -bounds.y)
            settle(made)
            return made
          })
          return { next, size: bounds }
        },
        () => {},
      )
      const peak = lab.highest()
      const keptBytes = kept.reduce((sum, { bytes }) => sum + bytes, 0)
      let restoreMs = 0
      const undo = await change(
        async () => {
          const next = document_.map((layer) => {
            const made = lab.surface(size)
            made.ctx.drawImage(layer.canvas, bounds.x, bounds.y)
            return made
          })
          const begin = performance.now()
          for (const [i, strip] of kept.entries())
            await strip.restore(next[Math.floor(i / strips.length)])
          next.forEach(settle)
          restoreMs = performance.now() - begin
          return { next, size }
        },
        () => kept.forEach((strip) => strip.release()),
      )
      return {
        takeMs,
        restoreMs,
        crop,
        undo,
        peak: peak - start,
        keptBytes,
        returned: lab.counted() === before,
      }
    }
    await pass()
    const result = await pass()
    observer?.disconnect()
    display.canvas.remove()
    release([...document_, display])
    return {
      ...result,
      clean: lab.counted() === start,
      calculatedBytes:
        strips.reduce((sum, { width, height }) => sum + width * height * 4, 0) *
        layers,
    }
  }, input)

for (const { name, layers, ...size } of TIMED)
  for (const candidate of CANDIDATES)
    test(`time ${name} ${candidate}`, async ({ page, browserName }) => {
      test.setTimeout(5 * 60000)
      const id = `cut-time-${name}-${candidate}${headed()}`
      const bounds = smaller(size)
      const bytes = (area: Size) => area.width * area.height * 4
      // Both sets of layers, the cut pixels and both displays.
      const highest =
        (layers + 1) * (bytes(size) + bytes(bounds)) +
        layers * (bytes(size) - bytes(bounds))
      await page.goto('/')
      guardHost(id, browserName, highest)
      const result = await timeOperation(page, {
        candidate,
        size,
        layers,
        bounds,
      })
      expect(result).toMatchObject({ returned: true, clean: true })
      if (candidate !== 'png')
        expect(result.keptBytes).toBe(result.calculatedBytes)
      record(id, browserName, {
        renderer: await rendererOf(page),
        workload: { name, ...size, layers },
        candidate,
        allowedPeak: highest,
        ...result,
      })
    })

for (const candidate of CANDIDATES)
  test(`process memory ${candidate}`, async ({ page, browserName }) => {
    test.setTimeout(15 * 60000)
    const id = `cut-memory-${candidate}${headed()}`
    const size = { width: 2560, height: 1440 }
    const layers = 4
    const bounds = smaller(size)
    const bytes = (area: Size) => area.width * area.height * 4
    guardHost(
      id,
      browserName,
      2 * layers * bytes(size) + layers * bytes(bounds),
    )
    await page.goto('/')
    const memory = processMemoryReader()
    try {
      const settled = async () => {
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => setTimeout(resolve, 100)),
            ),
        )
        return memory.read()
      }
      await page.evaluate(
        ({ size, layers }) => {
          const lab = window.cutLab
          Object.assign(window, {
            made: Array.from({ length: layers }, (_, i) =>
              lab.drawing(size, i + 1),
            ),
            kept: [],
          })
        },
        { size, layers },
      )
      const before = await settled()
      const counted = await page.evaluate(
        async ({ candidate, size, bounds }) => {
          const lab = window.cutLab
          const { made, kept } = window as unknown as {
            made: ReturnType<typeof lab.surface>[]
            kept: unknown[]
          }
          const start = lab.counted()
          for (const layer of made)
            for (const strip of lab.strips(size, bounds))
              kept.push(await lab.keep(candidate, layer, strip))
          return lab.counted() - start
        },
        { candidate, size, bounds },
      )
      const kept = await settled()
      await page.evaluate(() => {
        const { kept } = window as unknown as {
          kept: { release(): void }[]
        }
        while (kept.length) kept.pop()!.release()
      })
      const released = await settled()

      const rounds: { counted: number; process: ProcessBytes | null }[] = []
      const oneRound = () =>
        page.evaluate(
          async ({ candidate, bounds }) => {
            const lab = window.cutLab
            const { made } = window as unknown as {
              made: ReturnType<typeof lab.surface>[]
            }
            for (let i = 0; i < made.length; i++)
              made[i] = await lab.round(candidate, made[i], bounds)
            return lab.counted()
          },
          { candidate, bounds },
        )
      const highest = bytes(size) + bytes(bounds) + counted
      const levels = () => rounds.map(({ process }) => process?.private ?? 0)
      const grown = () => (levels().at(-1) ?? 0) - (before?.private ?? 0)
      const run = async (count: number) => {
        while (rounds.length < count && grown() < MOST_GROWTH)
          rounds.push({ counted: await oneRound(), process: await settled() })
      }
      await run(50)
      if (!isBounded(levels(), highest)) await run(200)
      const stopped = grown() >= MOST_GROWTH
      const bounded = !stopped && isBounded(levels(), highest)
      record(id, browserName, {
        candidate,
        counted,
        highest,
        before,
        kept,
        released,
        rounds,
        bounded,
        stopped,
      })
      expect(new Set(rounds.map(({ counted }) => counted)).size).toBe(1)
    } finally {
      memory.close()
    }
  })

test('many small canvases', async ({ page, browserName }) => {
  test.setTimeout(5 * 60000)
  await page.goto('/')
  const memory = processMemoryReader()
  try {
    // Four strips of each of 40 layers in each of 12 steps.
    const count = 4 * 40 * 12
    const before = await memory.read()
    const result = await page.evaluate(async (count) => {
      const lab = window.cutLab
      const begin = performance.now()
      const source = lab.random({ width: 64, height: 1 }, 'translucent')
      const all = []
      let wrong = 0
      const wanted = lab.bytesOf(source).join()
      for (let i = 0; i < count; i++) all.push(lab.copy(source.canvas))
      const madeMs = performance.now() - begin
      for (const one of all) if (lab.bytesOf(one).join() !== wanted) wrong++
      Object.assign(window, { all })
      return { madeMs, wrong, counted: lab.counted() }
    }, count)
    const held = await memory.read()
    await page.evaluate(() => {
      const { all } = window as unknown as {
        all: Parameters<typeof window.cutLab.release>[0][]
      }
      for (const one of all) window.cutLab.release(one)
    })
    record(`cut-many${headed()}`, browserName, {
      count,
      pixelBytes: count * 64 * 4,
      ...result,
      before,
      held,
      released: await memory.read(),
    })
    expect(result.wrong).toBe(0)
  } finally {
    memory.close()
  }
})
