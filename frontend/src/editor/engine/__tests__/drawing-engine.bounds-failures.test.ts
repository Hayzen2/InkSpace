import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DrawingDocument } from '../../document/drawing-document'
import {
  fillWithNumbers,
  H,
  openNow,
  project,
  setup,
  stroke,
  W,
  type EngineSetup,
} from '../../test-support/engine-test-kit'
import { PixelContext } from '../../test-support/pixel-canvas'
import { stateOfDocument } from '../../test-support/reference-document'

// Grows on one side of each direction and cuts on the other.
const BOUNDS = { x: 3, y: -2, width: W, height: H - 1 }
const DIRECTIONS = ['change', 'undo', 'redo'] as const

const content = (t: EngineSetup) => t.engine.activeDocument!.content

// A document whose next step in this direction changes the canvas.
async function ready(direction: (typeof DIRECTIONS)[number]) {
  const t = setup()
  await openNow(t, project('a', ['#ff0000', '', '#00ff00']))
  content(t).layers.forEach((layer, n) => {
    if (n !== 1) fillWithNumbers(layer, n)
  })
  const change = () => t.engine.changeBounds(BOUNDS, 'resize')
  if (direction !== 'change') change()
  if (direction === 'redo') await t.engine.undo()
  // A redraw is due, which a failed change must not lose.
  t.engine.setOpacity(content(t).layers[0].id, 0.5)
  const act = async () => {
    if (direction === 'change') change()
    else await t.engine[direction]()
  }
  return { t, act }
}

// Everything that a failed change could leave a trace in.
const everything = (t: EngineSetup) => ({
  state: stateOfDocument(content(t)),
  rasters: content(t).layers.map(({ raster, version, painted }) => ({
    canvas: raster.canvas,
    version,
    painted,
  })),
  visualVersion: content(t).visualVersion,
  steps: t.engine.steps(),
  undoable: [t.engine.canUndo(), t.engine.canRedo()],
  memory: [t.rasters.live, t.rasters.liveBytes, t.rasters.displayBytes],
  screen: [t.display.width, t.display.height, ...t.display.data],
  inPage: t.container.children.length,
  waiting: t.scheduler.pending,
  told: [...t.docEvents, ...t.sessionEvents],
})

async function expectNoTrace(t: EngineSetup, act: () => Promise<void>) {
  const { display } = t
  const before = everything(t)
  await expect(act()).rejects.toThrow()
  expect(t.display).toBe(display)
  const after = everything(t)
  expect(after).toEqual(before)
  after.rasters.forEach(({ canvas }, i) =>
    expect(canvas).toBe(before.rasters[i].canvas),
  )
}

// The change itself still works afterwards, and the redraw that was due is part of it.
async function expectWorks(t: EngineSetup, act: () => Promise<void>) {
  const { width } = content(t).meta
  const steps = t.engine.steps().length
  await act()
  expect(t.engine.steps().length).not.toBe(steps)
  expect(content(t).meta.width).toBe(width)
  expect(t.scheduler.pending).toBe(0)
}

afterEach(() => vi.restoreAllMocks())

describe.each(DIRECTIONS)('a failed %s of the canvas bounds', (direction) => {
  it('leaves no trace, whichever canvas cannot be made', async () => {
    const whole = await ready(direction)
    const start = whole.t.rasters.fake.count()
    await whole.act()
    const canvases = whole.t.rasters.fake.count() - start
    // Three layers, a display and the cut pixels of the two painted ones. Undo takes
    // only empty area away here.
    expect(canvases).toBeGreaterThanOrEqual(direction === 'undo' ? 4 : 6)

    const { t, act } = await ready(direction)
    for (let n = 1; n <= canvases; n++) {
      t.failAllocation(n)
      await expectNoTrace(t, act)
    }
    await expectWorks(t, act)
  })

  it('leaves no trace, whichever copy fails', async () => {
    const draw = PixelContext.prototype.drawImage
    let count = 0
    let failing = 0
    vi.spyOn(PixelContext.prototype, 'drawImage').mockImplementation(function (
      this: PixelContext,
      ...args
    ) {
      if (++count === failing) throw new Error('The copy failed')
      draw.apply(this, args)
    })
    const whole = await ready(direction)
    count = 0
    await whole.act()
    const copies = count
    // The cut and the kept part of each painted layer, and the new display.
    expect(copies).toBeGreaterThanOrEqual(8)

    const { t, act } = await ready(direction)
    for (failing = 1; failing <= copies; failing++) {
      count = 0
      await expectNoTrace(t, act)
    }
    failing = 0
    await expectWorks(t, act)
  })

  it('leaves no trace when a canvas lost its content', async () => {
    const { t, act } = await ready(direction)
    const { ctx } = content(t).layers[2].raster
    ctx.isContextLost = () => true
    await expectNoTrace(t, act)
    ctx.isContextLost = () => false
    await expectWorks(t, act)
  })

  it('goes back from every exchange without a new canvas', async () => {
    const { t, act } = await ready(direction)
    const { history } = t.engine.activeDocument!
    const record = {
      change: 'add',
      undo: 'confirmUndo',
      redo: 'confirmRedo',
    } as const
    let madeBefore = 0
    const fail = () => {
      madeBefore = t.rasters.fake.count()
      throw new Error('The exchange failed')
    }
    const exchanges = [
      () => vi.spyOn(t.display, 'replaceWith'),
      () => vi.spyOn(content(t), 'replaceCanvas'),
      () => vi.spyOn(history, record[direction]),
    ]
    for (const exchange of exchanges) {
      exchange().mockImplementationOnce(fail)
      await expectNoTrace(t, act)
      expect(t.rasters.fake.count()).toBe(madeBefore)
    }
    await expectWorks(t, act)
  })

  it('a listener that throws leaves a complete change and tells the others', async () => {
    const { t, act } = await ready(direction)
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failures = [new Error('First'), new Error('Second')]
    const seen: unknown[] = []
    const complete = () => {
      const { width, height } = content(t).meta
      seen.push([
        height,
        t.display.height,
        content(t).layers.every(
          ({ raster }) => raster.width === width && raster.height === height,
        ),
        t.engine.canUndo(),
      ])
    }
    t.engine.onDocumentChange = () => {
      complete()
      throw failures[0]
    }
    t.engine.onSessionChange = () => {
      complete()
      throw failures[1]
    }
    await act()
    const height = direction === 'undo' ? H : H - 1
    const expected = [height, height, true, direction !== 'undo']
    expect(seen).toEqual([expected, expected])
    expect(reported.mock.calls).toEqual(failures.map((failure) => [failure]))
  })

  it('work that is due sees only whole documents', async () => {
    const { t, act } = await ready(direction)
    const seen: DrawingDocument[] = []
    const look = () => {
      seen.push(t.engine.activeDocument!.serialize())
      t.engine.preview()
    }
    t.engine.onMemoryChange = look
    queueMicrotask(look)
    await act()
    await Promise.resolve()
    expect(seen.length).toBeGreaterThan(0)
    for (const { width, height, layers } of seen) {
      expect([H, H - 1]).toContain(height)
      for (const { png } of layers)
        if (png && !png.includes('FAKE'))
          expect(png).toContain(`-${width}x${height}-`)
    }
  })
})

it('a stroke still waits for its undo after a failed change', async () => {
  const { t } = await ready('change')
  stroke(t)
  t.failAllocation(1)
  expect(() => t.engine.changeBounds(BOUNDS, 'crop')).toThrow()
  expect(t.engine.steps().map(({ kind }) => kind)).toEqual(['stroke'])
})
