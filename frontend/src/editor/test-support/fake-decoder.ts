import { encodedImages, pixelCanvas, type PixelCanvas } from './pixel-canvas'
import { flushPromises } from './scheduling'

// Lets `deferredDecode` decode a real PNG URL, such as one from a fixture
// project, to pixels the test already knows.
export function registerImage(
  url: string,
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
) {
  encodedImages.set(url, { width, height, data: rgba.slice() })
}

// A layer image URL that `deferredDecode` understands: a solid colour of
// the given size. It passes the project validator's PNG check.
export function fakePng(width: number, height: number, color = '#ff0000') {
  return `data:image/png;base64,FAKE-${width}x${height}-${color.slice(1)}`
}

// An image decoder whose results the test delivers by hand, in any order
// and at any time, to interleave opens, restores and dispose.
export function deferredDecode() {
  type Job = {
    url: string
    resolve: (image: PixelCanvas) => void
    reject: (e: Error) => void
    settled: boolean
  }
  const jobs: Job[] = []
  const image = (url: string) => {
    const known = encodedImages.get(url)
    if (known) {
      const c = pixelCanvas(known.width, known.height)
      c.data.set(known.data)
      return c
    }
    const m = /FAKE-(\d+)x(\d+)-([0-9a-f]{6})$/i.exec(url)
    if (!m) throw new Error(`deferredDecode: not a fake image ${url}`)
    const c = pixelCanvas(+m[1], +m[2])
    c.ctx.fillStyle = `#${m[3]}`
    c.ctx.fillRect(0, 0, c.width, c.height)
    return c
  }
  const decode = (url: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      jobs.push({
        url,
        resolve: (img) => resolve(img as unknown as HTMLImageElement),
        reject,
        settled: false,
      })
    })
  const take = (i: number) => {
    const job = jobs.filter((j) => !j.settled)[i]
    if (!job) throw new Error('deferredDecode: no pending decode')
    job.settled = true
    return job
  }
  return {
    decode,
    get pending() {
      return jobs.filter((j) => !j.settled).length
    },
    // Settles the i-th pending decode (oldest first).
    resolve(i = 0) {
      const job = take(i)
      job.resolve(image(job.url))
    },
    reject(i = 0, message = 'Could not decode a raster layer') {
      take(i).reject(new Error(message))
    },
    // Resolves everything pending, including decodes started meanwhile.
    async drain() {
      while (jobs.some((j) => !j.settled)) {
        this.resolve(0)
        await flushPromises()
      }
    },
  }
}
