// A pixel-accurate stand-in for a canvas, so tests can compare exact pixels in
// Node. It supports only what the engine uses and throws on anything else, so
// a test never passes because the fake ignored a call.
export type Op =
  'source-over' | 'multiply' | 'screen' | 'overlay' | 'destination-out'

type State = {
  globalAlpha: number
  globalCompositeOperation: string
  fillStyle: string
  imageSmoothingEnabled: boolean
  transform: [number, number, number, number, number, number]
}
export type ContextState = State & { depth: number }

export interface PixelCanvas {
  width: number
  height: number
  data: Uint8ClampedArray
  ctx: PixelContext
  // Counts encodes; the returned URL identifies the pixels it was made from.
  encodes: number
  toDataURL(type?: string): string
  toBlob(callback: (blob: Blob | null) => void, type?: string): void
  getContext(): PixelContext
  remove(): void
  replaceWith(next: PixelCanvas): void
  classList: {
    contains(name: string): boolean
    toggle(name: string, on?: boolean): boolean
  }
}

const IDENTITY: State['transform'] = [1, 0, 0, 1, 0, 0]

function parseColor(style: string): [number, number, number, number] {
  let m = /^#([0-9a-f]{6})$/i.exec(style)
  if (m) {
    const n = parseInt(m[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]
  }
  m = /^rgba?\(([^)]+)\)$/.exec(style)
  if (m) {
    const [r, g, b, a = '1'] = m[1].split(',').map((s) => s.trim())
    return [+r, +g, +b, +a]
  }
  throw new Error(`pixelCanvas: unsupported fill style ${style}`)
}

function blend(op: Op, cb: number, cs: number): number {
  if (op === 'multiply') return cb * cs
  if (op === 'screen') return cb + cs - cb * cs
  if (op === 'overlay')
    return cb <= 0.5 ? 2 * cs * cb : cs + (2 * cb - 1) - cs * (2 * cb - 1)
  return cs
}

// Composites one straight-alpha source pixel onto one destination pixel.
// Values are 0–255 bytes; `alpha` is the extra global alpha.
export function compositePixel(
  op: Op,
  dst: ArrayLike<number>,
  src: ArrayLike<number>,
  alpha: number,
): [number, number, number, number] {
  const ab = dst[3] / 255
  const as = (src[3] / 255) * alpha
  if (op === 'destination-out') {
    const ao = ab * (1 - as)
    return [dst[0], dst[1], dst[2], Math.round(ao * 255)].map((v, i) =>
      i < 3 && ao === 0 ? 0 : v,
    ) as [number, number, number, number]
  }
  const ao = as + ab * (1 - as)
  if (ao === 0) return [0, 0, 0, 0]
  const out: number[] = []
  for (let i = 0; i < 3; i++) {
    const cb = dst[i] / 255
    const cs = src[i] / 255
    const mixed = (1 - ab) * cs + ab * blend(op, cb, cs)
    const co = (as * mixed + ab * cb * (1 - as)) / ao
    out.push(Math.round(co * 255))
  }
  return [out[0], out[1], out[2], Math.round(ao * 255)]
}

export class PixelContext {
  readonly calls: string[] = []
  private state: State = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000000',
    imageSmoothingEnabled: true,
    transform: [...IDENTITY],
  }
  private stack: State[] = []
  // A probe failure makes getImageData return transparent pixels, as a
  // browser that silently lost the backing store would.
  failReads = false
  failWrites = false

  constructor(readonly canvas: PixelCanvas) {}

  get globalAlpha() {
    return this.state.globalAlpha
  }
  set globalAlpha(v: number) {
    if (Number.isFinite(v) && v >= 0 && v <= 1) this.state.globalAlpha = v
  }
  get globalCompositeOperation() {
    return this.state.globalCompositeOperation
  }
  set globalCompositeOperation(v: string) {
    this.state.globalCompositeOperation = v
  }
  get fillStyle() {
    return this.state.fillStyle
  }
  set fillStyle(v: string) {
    this.state.fillStyle = v
  }
  get imageSmoothingEnabled() {
    return this.state.imageSmoothingEnabled
  }
  set imageSmoothingEnabled(v: boolean) {
    this.state.imageSmoothingEnabled = v
  }

  save() {
    this.calls.push('save')
    this.stack.push({ ...this.state, transform: [...this.state.transform] })
  }
  restore() {
    this.calls.push('restore')
    const s = this.stack.pop()
    if (s) this.state = s
  }
  setTransform(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ) {
    this.calls.push('setTransform')
    this.state.transform = [a, b, c, d, e, f]
  }
  resetTransform() {
    this.setTransform(1, 0, 0, 1, 0, 0)
  }
  scale(x: number, y: number) {
    this.calls.push('scale')
    const t = this.state.transform
    this.state.transform = [t[0] * x, t[1], t[2], t[3] * y, t[4], t[5]]
  }
  stateSnapshot(): ContextState {
    return {
      ...this.state,
      transform: [...this.state.transform],
      depth: this.stack.length,
    }
  }

  private identity() {
    const t = this.state.transform
    if (t.some((v, i) => v !== IDENTITY[i]))
      throw new Error('pixelCanvas: drawing with a transform is not supported')
  }
  private rect(x: number, y: number, w: number, h: number) {
    if (![x, y, w, h].every(Number.isInteger))
      throw new Error('pixelCanvas: rectangles must have integer edges')
    const x0 = Math.max(0, x),
      y0 = Math.max(0, y)
    const x1 = Math.min(this.canvas.width, x + w),
      y1 = Math.min(this.canvas.height, y + h)
    return { x0, y0, x1, y1 }
  }
  private write(i: number, px: ArrayLike<number>) {
    const d = this.canvas.data
    // As in browsers, a pixel keeps no color once it is fully transparent.
    const seen = Math.round(px[3]) > 0
    for (let part = 0; part < 4; part++) d[i + part] = seen ? px[part] : 0
  }
  private op(): Op {
    const op = this.state.globalCompositeOperation
    if (
      ![
        'source-over',
        'multiply',
        'screen',
        'overlay',
        'destination-out',
      ].includes(op)
    )
      throw new Error(`pixelCanvas: unsupported operation ${op}`)
    return op as Op
  }

  clearRect(x: number, y: number, w: number, h: number) {
    this.calls.push(`clearRect ${x},${y},${w},${h}`)
    this.identity()
    const r = this.rect(x, y, w, h)
    for (let py = r.y0; py < r.y1; py++)
      for (let px = r.x0; px < r.x1; px++)
        this.write((py * this.canvas.width + px) * 4, [0, 0, 0, 0])
  }

  fillRect(x: number, y: number, w: number, h: number) {
    this.calls.push(`fillRect ${x},${y},${w},${h}`)
    if (this.failWrites) throw new Error('pixelCanvas: write failed')
    this.identity()
    const [r0, g0, b0, a0] = parseColor(this.state.fillStyle)
    const src = [r0, g0, b0, Math.round(a0 * 255)]
    const op = this.op()
    const r = this.rect(x, y, w, h)
    const d = this.canvas.data
    for (let py = r.y0; py < r.y1; py++)
      for (let px = r.x0; px < r.x1; px++) {
        const i = (py * this.canvas.width + px) * 4
        this.write(
          i,
          compositePixel(op, d.subarray(i, i + 4), src, this.state.globalAlpha),
        )
      }
  }

  drawImage(source: PixelCanvas, ...a: number[]) {
    let sx = 0,
      sy = 0,
      sw = source.width,
      sh = source.height,
      dx: number,
      dy: number,
      dw: number,
      dh: number
    if (a.length === 2) [dx, dy, dw, dh] = [a[0], a[1], sw, sh]
    else if (a.length === 8) [sx, sy, sw, sh, dx, dy, dw, dh] = a
    else throw new Error('pixelCanvas: unsupported drawImage form')
    this.calls.push(`drawImage ${sx},${sy},${sw},${sh} ${dx},${dy},${dw},${dh}`)
    if (this.failWrites) throw new Error('pixelCanvas: write failed')
    this.identity()
    // Scaled draws (previews) sample the nearest source pixel.
    const op = this.op()
    const d = this.canvas.data
    const r = this.rect(dx, dy, dw, dh)
    for (let py = r.y0; py < r.y1; py++)
      for (let px = r.x0; px < r.x1; px++) {
        const qx = sx + Math.floor(((px - dx + 0.5) * sw) / dw),
          qy = sy + Math.floor(((py - dy + 0.5) * sh) / dh)
        if (qx < 0 || qy < 0 || qx >= source.width || qy >= source.height)
          continue
        const si = (qy * source.width + qx) * 4
        const i = (py * this.canvas.width + px) * 4
        this.write(
          i,
          compositePixel(
            op,
            d.subarray(i, i + 4),
            source.data.subarray(si, si + 4),
            this.state.globalAlpha,
          ),
        )
      }
  }

  // Brush dabs: a filled circle covers the pixels whose centres lie inside it.
  private circle: { x: number; y: number; r: number } | null = null
  beginPath() {
    this.circle = null
  }
  arc(x: number, y: number, r: number) {
    this.circle = { x, y, r }
  }
  fill() {
    const c = this.circle
    if (!c) return
    this.calls.push(`fill ${c.x},${c.y},${c.r}`)
    if (this.failWrites) throw new Error('pixelCanvas: write failed')
    const [r0, g0, b0, a0] = parseColor(this.state.fillStyle)
    const src = [r0, g0, b0, Math.round(a0 * 255)]
    const op = this.op()
    const d = this.canvas.data
    const x0 = Math.max(0, Math.floor(c.x - c.r)),
      x1 = Math.min(this.canvas.width, Math.ceil(c.x + c.r))
    const y0 = Math.max(0, Math.floor(c.y - c.r)),
      y1 = Math.min(this.canvas.height, Math.ceil(c.y + c.r))
    for (let py = y0; py < y1; py++)
      for (let px = x0; px < x1; px++) {
        if (Math.hypot(px + 0.5 - c.x, py + 0.5 - c.y) > c.r) continue
        const i = (py * this.canvas.width + px) * 4
        this.write(
          i,
          compositePixel(op, d.subarray(i, i + 4), src, this.state.globalAlpha),
        )
      }
  }

  getImageData(x: number, y: number, w: number, h: number) {
    this.calls.push(`getImageData ${x},${y},${w},${h}`)
    const out = new Uint8ClampedArray(w * h * 4)
    if (!this.failReads)
      for (let py = 0; py < h; py++)
        for (let px = 0; px < w; px++) {
          const qx = x + px,
            qy = y + py
          if (
            qx < 0 ||
            qy < 0 ||
            qx >= this.canvas.width ||
            qy >= this.canvas.height
          )
            continue
          const si = (qy * this.canvas.width + qx) * 4
          out.set(this.canvas.data.subarray(si, si + 4), (py * w + px) * 4)
        }
    return { data: out, width: w, height: h }
  }

  putImageData(
    img: { data: Uint8ClampedArray; width: number; height: number },
    x: number,
    y: number,
  ) {
    this.calls.push(`putImageData ${x},${y},${img.width},${img.height}`)
    if (this.failWrites) throw new Error('pixelCanvas: write failed')
    for (let py = 0; py < img.height; py++)
      for (let px = 0; px < img.width; px++) {
        const qx = x + px,
          qy = y + py
        if (
          qx < 0 ||
          qy < 0 ||
          qx >= this.canvas.width ||
          qy >= this.canvas.height
        )
          continue
        const si = (py * img.width + px) * 4
        this.write(
          (qy * this.canvas.width + qx) * 4,
          img.data.subarray(si, si + 4),
        )
      }
  }
}

// A place in the page for canvases.
export function canvasContainer() {
  const children: PixelCanvas[] = []
  return {
    children,
    append(canvas: PixelCanvas) {
      canvas.remove()
      children.push(canvas)
      containers.set(canvas, children)
    },
  }
}
const containers = new WeakMap<PixelCanvas, PixelCanvas[]>()

// Pixels behind every URL a fake canvas produced, so a fake decoder can turn
// them back into images.
export const encodedImages = new Map<
  string,
  { width: number; height: number; data: Uint8ClampedArray }
>()

export function pixelCanvas(width: number, height: number): PixelCanvas {
  const canvas = {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  } as PixelCanvas
  // Resizing a canvas clears it, as in browsers. Width 0 frees the buffer.
  let w = width,
    h = height
  Object.defineProperties(canvas, {
    width: {
      get: () => w,
      set: (v: number) => {
        w = v
        canvas.data = new Uint8ClampedArray(w * h * 4)
      },
    },
    height: {
      get: () => h,
      set: (v: number) => {
        h = v
        canvas.data = new Uint8ClampedArray(w * h * 4)
      },
    },
  })
  canvas.ctx = new PixelContext(canvas)
  canvas.getContext = () => canvas.ctx
  canvas.remove = () => {
    const siblings = containers.get(canvas)
    siblings?.splice(siblings.indexOf(canvas), 1)
    containers.delete(canvas)
  }
  // As in a page, a canvas without a place there cannot be replaced.
  canvas.replaceWith = (next) => {
    const siblings = containers.get(canvas)
    if (!siblings) return
    next.remove()
    siblings.splice(siblings.indexOf(canvas), 1, next)
    containers.set(next, siblings)
    containers.delete(canvas)
  }
  canvas.encodes = 0
  canvas.toDataURL = (type = 'image/png') => {
    canvas.encodes++
    let hash = 0
    for (const v of canvas.data) hash = (hash * 31 + v) >>> 0
    const url = `data:${type};base64,fake-${w}x${h}-${hash}`
    encodedImages.set(url, { width: w, height: h, data: canvas.data.slice() })
    return url
  }
  // Not a real image: the 33 bytes a PNG signature and header take, then an
  // empty IDAT chunk, which is all the export path reads to add its density.
  canvas.toBlob = (callback, type = 'image/png') => {
    const bytes = new Uint8Array(45)
    new DataView(bytes.buffer).setUint32(37, 0x49444154)
    callback(new Blob([bytes], { type }))
  }
  const classes = new Set<string>()
  canvas.classList = {
    contains: (name) => classes.has(name),
    toggle: (name, on = !classes.has(name)) => {
      if (on) classes.add(name)
      else classes.delete(name)
      return on
    },
  }
  return canvas
}

// Treats a fake as the DOM types the engine is written against.
export const asCanvas = (c: PixelCanvas) => c as unknown as HTMLCanvasElement
export const asContainer = (c: ReturnType<typeof canvasContainer>) =>
  c as unknown as HTMLElement
export const asContext = (c: PixelContext) =>
  c as unknown as CanvasRenderingContext2D

// Straight-alpha Porter-Duff source-over, the reference for browser tests.
export function normalOver(
  dst: [number, number, number, number],
  src: [number, number, number, number],
): [number, number, number, number] {
  return compositePixel('source-over', dst, src, 1)
}
