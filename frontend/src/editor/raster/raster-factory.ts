// Raster storage: every pixel buffer the engine creates (layers, merge
// results, restore buffers, export and preview canvases) comes from one
// factory, which counts them and estimates how much memory an operation
// will need before it starts.
//
// The estimates count pixel buffers only (4 bytes per pixel). They are not
// a measurement of browser memory: browsers may also keep GPU copies,
// decoded images and their own overhead, and a browser can close a tab
// before any check here runs. The budget lowers the risk; it cannot
// guarantee safety.

const MiB = 1024 * 1024

// Upper limit of the raster budget. 1 GiB is a provisional engineering
// choice, not a limit measured to be safe in every browser; `budgetFor`
// lowers it on devices that report less memory. Callers may inject any
// other budget into the factory.
export const RASTER_BUDGET_CEILING = 1024 * MiB

export const ALLOCATION_MESSAGE =
  'Not enough memory for this canvas. Close other tabs or use fewer or smaller layers.'

export type RasterPurpose = 'layer' | 'temp'

export interface RasterSurface {
  readonly width: number
  readonly height: number
  readonly bytes: number
  readonly purpose: RasterPurpose
  readonly canvas: HTMLCanvasElement
  readonly ctx: CanvasRenderingContext2D
  readonly released: boolean
  release(): void
}

export type DocSize = { width: number; height: number; layers: number }
export type CapacityRequest =
  | { kind: 'open' | 'new'; next: DocSize }
  | { kind: 'resize'; current: DocSize; next: DocSize }
  | { kind: 'grow' | 'restore' | 'export'; current: DocSize }

export interface CapacityEstimate {
  // Estimated bytes alive now: every unreleased raster plus the display.
  live: number
  // Estimated bytes of the document after the operation, display included.
  steady: number
  // Estimated bytes at the operation's worst moment.
  peak: number
  budget: number
  over: boolean
}

export class RasterAllocationError extends Error {
  constructor() {
    super(ALLOCATION_MESSAGE)
    this.name = 'RasterAllocationError'
  }
}

const mib = (bytes: number) => Math.max(1, Math.round(bytes / MiB))

export class RasterBudgetError extends Error {
  constructor(readonly estimate: CapacityEstimate) {
    super(
      `This needs about ${mib(estimate.peak)} MiB of canvas memory, more than the ${mib(estimate.budget)} MiB this browser allows Inkspace. Use fewer or smaller layers.`,
    )
    this.name = 'RasterBudgetError'
  }
}

export type CanvasSource = (
  width: number,
  height: number,
) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null

export interface RasterFactory {
  create(width: number, height: number, purpose?: RasterPurpose): RasterSurface
  estimate(request: CapacityRequest): CapacityEstimate
  // Like estimate, but throws RasterBudgetError when over the budget unless
  // the caller explicitly allows it (an existing project the user chose to
  // open after a warning).
  check(
    request: CapacityRequest,
    options?: { allowOver?: boolean },
  ): CapacityEstimate
  // The display canvas belongs to the renderer, not the factory, but it
  // takes memory too, so the renderer reports its size here.
  setDisplayBytes(bytes: number): void
  // Called whenever live or display bytes change.
  onChange: (() => void) | null
  readonly live: number
  readonly liveBytes: number
  readonly displayBytes: number
  readonly budget: number
}

// `navigator.deviceMemory` is a rough, rounded and capped indicator of the
// memory installed in the device, not of the memory free right now. It may
// only lower the budget, never raise it.
export function budgetFor(maxBytes: number, deviceMemoryGiB?: number): number {
  if (
    deviceMemoryGiB === undefined ||
    !Number.isFinite(deviceMemoryGiB) ||
    deviceMemoryGiB <= 0
  )
    return maxBytes
  return Math.min(maxBytes, (deviceMemoryGiB * 1024 * MiB) / 4)
}

const bytesOf = (width: number, height: number) => width * height * 4
const steadyOf = (d: DocSize) => (d.layers + 1) * bytesOf(d.width, d.height)

export function createRasterFactory(options: {
  budget: number
  createCanvas: CanvasSource
}): RasterFactory {
  let live = 0
  let liveBytes = 0
  let displayBytes = 0

  function probe(ctx: CanvasRenderingContext2D, width: number, height: number) {
    // Browsers can return a context whose backing store was never
    // allocated. Writing and reading back one pixel finds that out cheaply.
    ctx.save()
    try {
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#ff0000'
      ctx.fillRect(width - 1, height - 1, 1, 1)
      const px = ctx.getImageData(width - 1, height - 1, 1, 1).data
      ctx.clearRect(width - 1, height - 1, 1, 1)
      return px[0] === 255 && px[3] === 255
    } catch {
      return false
    } finally {
      ctx.restore()
    }
  }

  function create(
    width: number,
    height: number,
    purpose: RasterPurpose = 'layer',
  ): RasterSurface {
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 1 ||
      height < 1
    )
      throw new Error(`Invalid raster size ${width} × ${height}`)
    const made = options.createCanvas(width, height)
    if (!made) throw new RasterAllocationError()
    const { canvas, ctx } = made
    if (
      canvas.width !== width ||
      canvas.height !== height ||
      !probe(ctx, width, height)
    ) {
      canvas.width = canvas.height = 0
      throw new RasterAllocationError()
    }
    const bytes = bytesOf(width, height)
    live++
    liveBytes += bytes
    factory.onChange?.()
    let released = false
    const guard = () => {
      if (released) throw new Error('This raster was released')
    }
    return {
      width,
      height,
      bytes,
      purpose,
      get canvas() {
        guard()
        return canvas
      },
      get ctx() {
        guard()
        return ctx
      },
      get released() {
        return released
      },
      release() {
        if (released) return
        released = true
        live--
        liveBytes -= bytes
        canvas.width = canvas.height = 0
        factory.onChange?.()
      },
    }
  }

  function estimate(request: CapacityRequest): CapacityEstimate {
    const now = liveBytes + displayBytes
    let steady: number
    let peak: number
    switch (request.kind) {
      case 'open': {
        const b = bytesOf(request.next.width, request.next.height)
        // New layers, a resized display and one decoded image at a time.
        steady = steadyOf(request.next)
        peak = now + request.next.layers * b + b + b
        break
      }
      case 'new': {
        const b = bytesOf(request.next.width, request.next.height)
        steady = steadyOf(request.next)
        peak = now + steady + b
        break
      }
      case 'resize': {
        const b = bytesOf(request.next.width, request.next.height)
        // Preparing a resize reads each current layer back once to encode it.
        steady = steadyOf(request.next)
        peak =
          now +
          bytesOf(request.current.width, request.current.height) +
          steady +
          b
        break
      }
      case 'grow': {
        const b = bytesOf(request.current.width, request.current.height)
        steady = steadyOf(request.current) + b
        peak = now + b
        break
      }
      case 'restore': {
        const b = bytesOf(request.current.width, request.current.height)
        // A temporary raster and the decoded image.
        steady = steadyOf(request.current)
        peak = now + 2 * b
        break
      }
      case 'export': {
        const b = bytesOf(request.current.width, request.current.height)
        steady = steadyOf(request.current)
        peak = now + b
        break
      }
    }
    return {
      live: now,
      steady,
      peak,
      budget: options.budget,
      over: peak > options.budget,
    }
  }

  const factory: RasterFactory = {
    create,
    estimate,
    check(request, opts = {}) {
      const e = estimate(request)
      if (e.over && !opts.allowOver) throw new RasterBudgetError(e)
      return e
    },
    setDisplayBytes(bytes: number) {
      if (displayBytes === bytes) return
      displayBytes = bytes
      factory.onChange?.()
    },
    onChange: null,
    get live() {
      return live
    },
    get liveBytes() {
      return liveBytes
    },
    get displayBytes() {
      return displayBytes
    },
    budget: options.budget,
  }
  return factory
}

export function createCanvasRasterFactory(budget: number): RasterFactory {
  return createRasterFactory({
    budget,
    createCanvas(width, height) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      return ctx ? { canvas, ctx } : null
    },
  })
}
