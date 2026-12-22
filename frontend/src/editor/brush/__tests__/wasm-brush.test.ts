import { describe, expect, it, vi } from 'vitest'
import { asContext, pixelCanvas } from '../../test-support/pixel-canvas'
import {
  BrushCommitError,
  BrushComputeError,
  loadWasmBrush,
  wasmBrush,
  type PaintPatch,
  type WasmLoader,
} from '../wasm-brush'

const options = { size: 4, opacity: 100, color: '#102030', eraser: false }
const a = { x: 2, y: 2, pressure: 1 }
const b = { x: 5, y: 3, pressure: 1 }
const region = { x: 1, y: 1, width: 4, height: 3 }

function loader(overrides: {
  ok?: boolean
  type?: string
  module?: unknown
  fetchFails?: boolean
}): WasmLoader {
  return {
    fetch: async () => {
      if (overrides.fetchFails) throw new Error('offline')
      return {
        ok: overrides.ok ?? true,
        headers: new Headers({
          'content-type': overrides.type ?? 'text/javascript',
        }),
      }
    },
    load: async () => overrides.module,
  }
}

const kernel: PaintPatch = (pixels) => {
  for (let i = 0; i < pixels.length; i += 4) pixels.set([16, 32, 48, 255], i)
}

describe('loadWasmBrush', () => {
  it('returns null when the module is missing, not JavaScript, fails to init or lacks paint_patch', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const init = async () => {}
    expect(await loadWasmBrush(loader({ ok: false }))).toBeNull()
    expect(await loadWasmBrush(loader({ type: 'text/html' }))).toBeNull()
    expect(await loadWasmBrush(loader({ fetchFails: true }))).toBeNull()
    expect(
      await loadWasmBrush(
        loader({
          module: {
            default: async () => {
              throw new Error('init')
            },
            paint_patch: kernel,
          },
        }),
      ),
    ).toBeNull()
    expect(
      await loadWasmBrush(loader({ module: { default: init } })),
    ).toBeNull()
    expect(
      await loadWasmBrush(
        loader({ module: { default: init, paint_patch: kernel } }),
      ),
    ).not.toBeNull()
    warn.mockRestore()
  })
})

describe('wasmBrush adapter', () => {
  it('reads the region, runs the kernel on the copy and writes it back once', () => {
    const c = pixelCanvas(8, 6)
    const seen: number[][] = []
    wasmBrush((pixels, w, h, left, top, ...rest) => {
      seen.push([w, h, left, top, rest.length])
      kernel(pixels, w, h, left, top, ...rest)
    }).paint(asContext(c.ctx), a, b, options, region)
    expect(seen).toEqual([[4, 3, 1, 1, 12]])
    expect(c.ctx.calls.filter((x) => /ImageData/.test(x))).toEqual([
      'getImageData 1,1,4,3',
      'putImageData 1,1,4,3',
    ])
    expect(
      Array.from(c.data.slice((1 * 8 + 1) * 4, (1 * 8 + 1) * 4 + 4)),
    ).toEqual([16, 32, 48, 255])
    expect(c.data[0 + 3]).toBe(0)
  })

  it('writes nothing when the kernel throws', () => {
    const c = pixelCanvas(8, 6)
    const brush = wasmBrush((pixels) => {
      pixels.fill(255)
      throw new Error('trap')
    })
    expect(() => brush.paint(asContext(c.ctx), a, b, options, region)).toThrow(
      BrushComputeError,
    )
    expect(c.ctx.calls.some((x) => x.startsWith('putImageData'))).toBe(false)
    expect(c.data.every((v) => v === 0)).toBe(true)
  })

  it('reports a failed read as a compute error', () => {
    const c = pixelCanvas(8, 6)
    const ctx = asContext(c.ctx)
    ctx.getImageData = () => {
      throw new Error('read')
    }
    expect(() => wasmBrush(kernel).paint(ctx, a, b, options, region)).toThrow(
      BrushComputeError,
    )
  })

  it('reports commit errors from putImageData', () => {
    const c = pixelCanvas(8, 6)
    c.ctx.failWrites = true
    expect(() =>
      wasmBrush(kernel).paint(asContext(c.ctx), a, b, options, region),
    ).toThrow(BrushCommitError)
  })

  it('does nothing for an empty region', () => {
    const c = pixelCanvas(8, 6)
    const paint = vi.fn()
    wasmBrush(paint).paint(asContext(c.ctx), a, b, options, {
      x: 0,
      y: 0,
      width: 0,
      height: 3,
    })
    expect(paint).not.toHaveBeenCalled()
    expect(c.ctx.calls).toEqual([])
  })
})
