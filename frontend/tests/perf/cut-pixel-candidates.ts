// Four ways to keep the pixels that a smaller canvas cuts off, as they would run in the
// page. Everything is inside one function, because Playwright sends its text there.
export type Candidate = 'canvas' | 'imageData' | 'bitmap' | 'png'
export const CANDIDATES: Candidate[] = ['canvas', 'imageData', 'bitmap', 'png']

export interface Area {
  x: number
  y: number
  width: number
  height: number
}
type Size = { width: number; height: number }
type Surface = Size & {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}
// Kept pixels: what is counted, how they are put back, and how they are let go.
interface Kept {
  bytes: number
  restore(target: Surface): Promise<void> | void
  release(): void
}
export interface Fault {
  // One byte of a restored strip is wrong.
  changedByte?: boolean
  // One strip of each round is never released.
  forgottenRelease?: boolean
}
export interface CutLab {
  counted(): number
  highest(): number
  resetHighest(): void
  strips(canvas: Size, bounds: Area): Area[]
  surface(size: Size): Surface
  release(surface: Surface): void
  copy(source: HTMLCanvasElement): Surface
  random(size: Size, kind: 'opaque' | 'translucent' | 'transparent'): Surface
  drawing(size: Size, seed: number): Surface
  bytesOf(surface: Surface): Uint8ClampedArray
  keep(name: Candidate, from: Surface, strip: Area): Promise<Kept> | Kept
  // Cuts `surface` to `bounds` and puts it back. Returns the new surface.
  round(
    name: Candidate,
    surface: Surface,
    bounds: Area,
    fault?: Fault,
  ): Promise<Surface>
}
declare global {
  interface Window {
    cutLab: CutLab
  }
}

export function installCutLab() {
  let counted = 0
  let highest = 0
  const count = (bytes: number) => {
    counted += bytes
    highest = Math.max(highest, counted)
  }

  function surface({ width, height }: Size): Surface {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No canvas memory')
    ctx.imageSmoothingEnabled = false
    // The same test pixel that the app reads from every new canvas. It also decides what
    // Chromium does on a graphics card: without it, released canvases stay in memory
    // for many rounds.
    ctx.fillStyle = '#ff0000'
    ctx.fillRect(width - 1, height - 1, 1, 1)
    if (ctx.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255)
      throw new Error('No canvas memory')
    ctx.clearRect(width - 1, height - 1, 1, 1)
    count(width * height * 4)
    return { width, height, canvas, ctx }
  }
  function release({ width, height, canvas }: Surface) {
    canvas.width = canvas.height = 0
    count(-width * height * 4)
  }

  // Seeded, so every candidate and every browser gets the same pixels.
  function numbers(seed: number) {
    let s = seed >>> 0
    return () => {
      s = (s + 0x6d2b79f5) >>> 0
      let t = s
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  const keepers: Record<
    Candidate,
    (from: Surface, strip: Area) => Promise<Kept> | Kept
  > = {
    canvas(from, { x, y, width, height }) {
      const kept = surface({ width, height })
      kept.ctx.drawImage(from.canvas, x, y, width, height, 0, 0, width, height)
      return {
        bytes: width * height * 4,
        restore: (target) => target.ctx.drawImage(kept.canvas, x, y),
        release: () => release(kept),
      }
    },
    imageData(from, { x, y, width, height }) {
      let data: ImageData | null = from.ctx.getImageData(x, y, width, height)
      const bytes = data.data.byteLength
      count(bytes)
      return {
        bytes,
        restore: (target) => target.ctx.putImageData(data!, x, y),
        release() {
          data = null
          count(-bytes)
        },
      }
    },
    async bitmap(from, { x, y, width, height }) {
      const bitmap = await createImageBitmap(from.canvas, x, y, width, height)
      const bytes = width * height * 4
      count(bytes)
      return {
        bytes,
        restore: (target) => target.ctx.drawImage(bitmap, x, y),
        release() {
          bitmap.close()
          count(-bytes)
        },
      }
    },
    png(from, { x, y, width, height }) {
      const strip = surface({ width, height })
      strip.ctx.drawImage(from.canvas, x, y, width, height, 0, 0, width, height)
      let url = strip.canvas.toDataURL('image/png')
      const bytes = url.length
      count(bytes)
      release(strip)
      return {
        bytes,
        async restore(target) {
          const image = new Image()
          await new Promise((resolve, reject) => {
            image.onload = resolve
            image.onerror = reject
            image.src = url
          })
          target.ctx.drawImage(image, x, y)
        },
        release() {
          url = ''
          count(-bytes)
        },
      }
    },
  }

  const lab: CutLab = {
    counted: () => counted,
    highest: () => highest,
    resetHighest: () => (highest = counted),
    // Above and below over the full width, left and right beside what stays.
    strips(canvas, bounds) {
      const left = Math.max(0, bounds.x)
      const top = Math.max(0, bounds.y)
      const right = Math.min(canvas.width, bounds.x + bounds.width)
      const bottom = Math.min(canvas.height, bounds.y + bounds.height)
      return [
        { x: 0, y: 0, width: canvas.width, height: top },
        {
          x: 0,
          y: bottom,
          width: canvas.width,
          height: canvas.height - bottom,
        },
        { x: 0, y: top, width: left, height: bottom - top },
        {
          x: right,
          y: top,
          width: canvas.width - right,
          height: bottom - top,
        },
      ].filter(({ width, height }) => width > 0 && height > 0)
    },
    surface,
    release,
    copy(source) {
      const made = surface(source)
      made.ctx.drawImage(source, 0, 0)
      return made
    },
    random(size, kind) {
      const made = surface(size)
      const image = made.ctx.createImageData(size.width, size.height)
      const random = numbers(size.width * 31 + size.height)
      for (let i = 0; i < image.data.length; i += 4) {
        for (let c = 0; c < 3; c++) image.data[i + c] = random() * 256
        image.data[i + 3] =
          kind === 'opaque' ? 255 : kind === 'transparent' ? 0 : (i / 4) % 256
      }
      made.ctx.putImageData(image, 0, 0)
      return made
    },
    // Something like a drawing: many translucent shapes over empty areas.
    drawing(size, seed) {
      const made = surface(size)
      const random = numbers(seed)
      for (let i = 0; i < 400; i++) {
        made.ctx.fillStyle = `hsla(${random() * 360}, 70%, 50%, ${0.1 + random() * 0.9})`
        made.ctx.beginPath()
        made.ctx.arc(
          random() * size.width,
          random() * size.height,
          (0.005 + random() * 0.05) * size.width,
          0,
          Math.PI * 2,
        )
        made.ctx.fill()
      }
      return made
    },
    bytesOf: ({ ctx, width, height }) =>
      ctx.getImageData(0, 0, width, height).data,
    keep: (name, from, strip) => keepers[name](from, strip),
    async round(name, before, bounds, fault = {}) {
      const kept: Kept[] = []
      for (const strip of lab.strips(before, bounds))
        kept.push(await keepers[name](before, strip))
      const { x, y, width, height } = bounds
      const smaller = surface(bounds)
      smaller.ctx.drawImage(
        before.canvas,
        ...[x, y, width, height],
        ...[0, 0, width, height],
      )
      release(before)
      // As in the app, the smaller canvas goes away once the larger one is complete.
      const after = surface(before)
      after.ctx.drawImage(
        smaller.canvas,
        ...[0, 0, width, height],
        ...[x, y, width, height],
      )
      for (const strip of kept) await strip.restore(after)
      release(smaller)
      if (fault.changedByte) {
        const pixel = after.ctx.getImageData(0, 0, 1, 1)
        pixel.data[0] ^= 1
        after.ctx.putImageData(pixel, 0, 0)
      }
      for (const [i, strip] of kept.entries())
        if (i || !fault.forgottenRelease) strip.release()
      return after
    },
  }
  window.cutLab = lab
}
