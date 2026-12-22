// Browser-side adapter for the Rust brush: only the pixels of the region a
// segment can touch cross the JavaScript/WASM boundary.
import type { Rect } from '../geometry'

export interface BrushSample {
  x: number
  y: number
  pressure: number
}
export interface BrushOptions {
  size: number
  opacity: number
  color: string
  eraser: boolean
}
export interface RasterBrush {
  // Paints one segment inside `region`, which the engine has already
  // clipped to the canvas. Throws `BrushComputeError` when nothing was
  // written and `BrushCommitError` when writing the result failed.
  paint(
    ctx: CanvasRenderingContext2D,
    start: BrushSample,
    end: BrushSample,
    options: BrushOptions,
    region: Rect,
  ): void
}

// The layer was not touched, so the segment can be painted another way.
export class BrushComputeError extends Error {
  constructor(cause: unknown) {
    super('The Rust brush could not paint this segment', { cause })
    this.name = 'BrushComputeError'
  }
}

// Writing the result back failed, so the layer may be in an unknown state.
export class BrushCommitError extends Error {
  constructor(cause: unknown) {
    super('The Rust brush result could not be written to the layer', { cause })
    this.name = 'BrushCommitError'
  }
}

export type PaintPatch = (
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  left: number,
  top: number,
  x0: number,
  y0: number,
  p0: number,
  x1: number,
  y1: number,
  p1: number,
  size: number,
  opacity: number,
  r: number,
  g: number,
  b: number,
  eraser: boolean,
) => void

type WasmModule = {
  default: (input?: unknown) => Promise<unknown>
  paint_patch?: PaintPatch
}

// Wraps the kernel in two phases. The kernel works on a copy of the region,
// and the layer is written once, only after the kernel returned normally.
// This does not depend on what wasm-bindgen copies back after a trap, so a
// failed kernel can never leave half a segment on the layer.
export function wasmBrush(paintPatch: PaintPatch): RasterBrush {
  return {
    paint(ctx, start, end, options, region) {
      const { x, y, width, height } = region
      if (width <= 0 || height <= 0) return
      let patch: ImageData
      try {
        patch = ctx.getImageData(x, y, width, height)
        const rgb = /^#[0-9a-f]{6}$/i.test(options.color)
          ? options.color.slice(1)
          : '333333'
        const color = Number.parseInt(rgb, 16)
        paintPatch(
          patch.data,
          width,
          height,
          x,
          y,
          start.x,
          start.y,
          start.pressure,
          end.x,
          end.y,
          end.pressure,
          options.size,
          options.opacity / 100,
          (color >>> 16) & 255,
          (color >>> 8) & 255,
          color & 255,
          options.eraser,
        )
      } catch (error) {
        throw new BrushComputeError(error)
      }
      try {
        ctx.putImageData(patch, x, y)
      } catch (error) {
        throw new BrushCommitError(error)
      }
    },
  }
}

export interface WasmLoader {
  fetch: (
    uri: string,
    init: RequestInit,
  ) => Promise<Pick<Response, 'ok' | 'headers'>>
  load: (uri: string) => Promise<unknown>
}

const browserLoader: WasmLoader = {
  fetch: (uri, init) => fetch(uri, init),
  load: (uri) => import(/* @vite-ignore */ uri),
}

export async function loadWasmBrush(
  loader: WasmLoader = browserLoader,
): Promise<RasterBrush | null> {
  const uri = `${import.meta.env.BASE_URL}wasm/ink_brush.js`
  try {
    // npm dev works before wasm-pack is installed; Docker always builds the module.
    const probe = await loader.fetch(uri, { method: 'HEAD' })
    if (!probe.ok || !probe.headers.get('content-type')?.includes('javascript'))
      return null
    const module = (await loader.load(uri)) as WasmModule
    await module.default()
    if (typeof module.paint_patch !== 'function') return null
    return wasmBrush(module.paint_patch)
  } catch (error) {
    console.warn(
      'Inkspace Rust/WASM brush unavailable; using Canvas 2D fallback.',
      error,
    )
    return null
  }
}
