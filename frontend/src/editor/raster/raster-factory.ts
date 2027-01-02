import {
  RasterBudgetError,
  estimateCapacity,
  rasterBytes,
  type CapacityEstimate,
  type CapacityRequest,
} from './memory-budget'

export const ALLOCATION_MESSAGE =
  'Not enough memory for this canvas. Close other tabs or use fewer or smaller layers.'

export type RasterPurpose = 'layer' | 'temp' | 'cut' | 'display'

// A pixel buffer. Its owner must release it when it is no longer needed; using
// it afterwards throws.
export interface RasterSurface {
  readonly width: number
  readonly height: number
  readonly bytes: number
  readonly purpose: RasterPurpose
  readonly canvas: HTMLCanvasElement
  readonly ctx: CanvasRenderingContext2D
  readonly released: boolean
  release(): void
  // Ends the counting without freeing the canvas, which now belongs to the caller.
  handOver(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
}

export class RasterAllocationError extends Error {
  constructor() {
    super(ALLOCATION_MESSAGE)
    this.name = 'RasterAllocationError'
  }
}

export type CanvasSource = (
  width: number,
  height: number,
) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null

// Every engine pixel buffer comes from one factory, so memory use stays counted.
export interface RasterFactory {
  create(width: number, height: number, purpose?: RasterPurpose): RasterSurface
  estimate(request: CapacityRequest): CapacityEstimate
  // Throws RasterBudgetError when over the budget, unless the caller allows it.
  check(
    request: CapacityRequest,
    options?: { allowOver?: boolean },
  ): CapacityEstimate
  // The renderer owns the display canvas and reports its size here.
  setDisplayBytes(bytes: number): void
  // The display that estimates count: the one of the largest open document. Showing
  // it later then never needs more than was checked.
  reserveDisplay(bytes: number): void
  // Called whenever live or display bytes change.
  onChange: (() => void) | null
  readonly live: number
  readonly liveBytes: number
  readonly displayBytes: number
  readonly budget: number
}

// Browsers can return a context without memory behind it. Writing and reading
// back one pixel reveals that.
function hasBackingStore(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
) {
  ctx.save()
  try {
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#ff0000'
    ctx.fillRect(width - 1, height - 1, 1, 1)
    const pixel = ctx.getImageData(width - 1, height - 1, 1, 1).data
    ctx.clearRect(width - 1, height - 1, 1, 1)
    return pixel[0] === 255 && pixel[3] === 255
  } catch {
    return false
  } finally {
    ctx.restore()
  }
}

// Setting a canvas to 0 × 0 frees its pixels without waiting for garbage
// collection.
export function freeCanvas(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0
}

export function createRasterFactory(options: {
  budget: number
  createCanvas: CanvasSource
}): RasterFactory {
  let live = 0
  let liveBytes = 0
  let displayBytes = 0
  let reservedBytes = 0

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
      !hasBackingStore(ctx, width, height)
    ) {
      freeCanvas(canvas)
      throw new RasterAllocationError()
    }
    const bytes = rasterBytes(width, height)
    live++
    liveBytes += bytes
    factory.onChange?.()
    let released = false
    const assertUsable = () => {
      if (released) throw new Error('This raster was released')
    }
    const stopCounting = () => {
      released = true
      live--
      liveBytes -= bytes
      factory.onChange?.()
    }
    return {
      width,
      height,
      bytes,
      purpose,
      get canvas() {
        assertUsable()
        return canvas
      },
      get ctx() {
        assertUsable()
        return ctx
      },
      get released() {
        return released
      },
      release() {
        if (released) return
        freeCanvas(canvas)
        stopCounting()
      },
      handOver() {
        assertUsable()
        stopCounting()
        return { canvas, ctx }
      },
    }
  }

  const estimate = (request: CapacityRequest) =>
    estimateCapacity(
      request,
      liveBytes + Math.max(displayBytes, reservedBytes),
      options.budget,
    )

  const factory: RasterFactory = {
    create,
    estimate,
    check(request, checkOptions = {}) {
      const result = estimate(request)
      if (result.over && !checkOptions.allowOver)
        throw new RasterBudgetError(result)
      return result
    },
    setDisplayBytes(bytes: number) {
      if (displayBytes === bytes) return
      displayBytes = bytes
      factory.onChange?.()
    },
    reserveDisplay(bytes: number) {
      if (reservedBytes === bytes) return
      reservedBytes = bytes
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
