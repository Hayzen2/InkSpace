/** Browser-side adapter: only dirty patch pixels cross the JS/WASM boundary. */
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
  paint(
    ctx: CanvasRenderingContext2D,
    start: BrushSample,
    end: BrushSample,
    options: BrushOptions,
  ): void
}

type WasmModule = {
  default: (input?: unknown) => Promise<unknown>
  paint_patch: (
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
}

export async function loadWasmBrush(): Promise<RasterBrush | null> {
  const base = import.meta.env.BASE_URL
  const uri = `${base}wasm/ink_brush.js`
  try {
    // npm dev works before wasm-pack is installed; Docker always builds the module.
    const probe = await fetch(uri, { method: 'HEAD' })
    if (!probe.ok || !probe.headers.get('content-type')?.includes('javascript'))
      return null
    const module = (await import(/* @vite-ignore */ uri)) as WasmModule
    await module.default()
    if (typeof module.paint_patch !== 'function') return null
    return {
      paint(ctx, start, end, options) {
        const width = ctx.canvas.width
        const height = ctx.canvas.height
        const pad = Math.max(2, Math.ceil(options.size / 2) + 2)
        const left = Math.max(0, Math.floor(Math.min(start.x, end.x) - pad))
        const top = Math.max(0, Math.floor(Math.min(start.y, end.y) - pad))
        const right = Math.min(width, Math.ceil(Math.max(start.x, end.x) + pad))
        const bottom = Math.min(
          height,
          Math.ceil(Math.max(start.y, end.y) + pad),
        )
        if (right <= left || bottom <= top) return
        const patch = ctx.getImageData(left, top, right - left, bottom - top)
        const rgb = /^#[0-9a-f]{6}$/i.test(options.color)
          ? options.color.slice(1)
          : '333333'
        const color = parseInt(rgb, 16)
        module.paint_patch(
          patch.data,
          patch.width,
          patch.height,
          left,
          top,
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
        ctx.putImageData(patch, left, top)
      },
    }
  } catch (error) {
    console.warn(
      'Inkspace Rust/WASM brush unavailable; using Canvas 2D fallback.',
      error,
    )
    return null
  }
}
