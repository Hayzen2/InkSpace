// Real project archives and layer images, and copies damaged in one known way.
import { crc32 } from 'node:zlib'
import { strToU8, zipSync, zlibSync } from 'fflate'
import type { DrawingDocument } from '../../editor/document/drawing-document'

type Bytes = Uint8Array<ArrayBuffer>
const own = (bytes: Uint8Array): Bytes => new Uint8Array(bytes)

const LOCAL_NAME = 30
const NAME = 'project.json'

export function blobOf(bytes: Uint8Array) {
  return new Blob([own(bytes)], { type: 'application/zip' })
}

export function archiveOf(content: unknown): Bytes {
  const data =
    content instanceof Uint8Array
      ? content
      : strToU8(typeof content === 'string' ? content : JSON.stringify(content))
  return own(zipSync({ [NAME]: data }, { level: 4 }))
}

function centralDirectory(view: DataView) {
  return view.getUint32(view.byteLength - 22 + 16, true)
}

// Changes fields of the only entry in both of its headers.
function alter(
  archive: Bytes,
  fields: {
    size?: (size: number) => number
    crc?: (crc: number) => number
    flags?: number
    method?: number
  },
): Bytes {
  const bytes = own(archive)
  const view = new DataView(bytes.buffer)
  const central = centralDirectory(view)
  for (const [flags, method, crc, size] of [
    [6, 8, 14, 22],
    [central + 8, central + 10, central + 16, central + 24],
  ]) {
    if (fields.flags !== undefined) view.setUint16(flags, fields.flags, true)
    if (fields.method !== undefined) view.setUint16(method, fields.method, true)
    if (fields.crc)
      view.setUint32(crc, fields.crc(view.getUint32(crc, true)), true)
    if (fields.size)
      view.setUint32(size, fields.size(view.getUint32(size, true)), true)
  }
  return bytes
}

export function withWrongChecksum(archive: Bytes) {
  return alter(archive, { crc: (crc) => (crc ^ 1) >>> 0 })
}

// The second entry gets its final name afterwards, because no library writes the
// same name twice.
export function withTwoProjects(first: unknown, second: unknown): Bytes {
  const bytes = own(
    zipSync({
      [NAME]: strToU8(JSON.stringify(first)),
      'project.jsom': strToU8(JSON.stringify(second)),
    }),
  )
  const from = strToU8('project.jsom')
  for (let i = 0; i + from.length <= bytes.length; i++)
    if (from.every((byte, j) => bytes[i + j] === byte))
      bytes[i + from.length - 1] = 'n'.charCodeAt(0)
  return bytes
}

export const brokenArchives: Record<string, (archive: Bytes) => Bytes> = {
  'declares too few bytes': (a) => alter(a, { size: () => 100 }),
  'declares too many bytes': (a) => alter(a, { size: (n) => n + 50 }),
  'is cut in the compressed data': (a) => {
    // The directory still describes the full entry, so only the data is short.
    const view = new DataView(a.buffer)
    const central = centralDirectory(view)
    const cut = 40
    const bytes = own(
      new Uint8Array([...a.subarray(0, central - cut), ...a.subarray(central)]),
    )
    new DataView(bytes.buffer).setUint32(
      bytes.length - 22 + 16,
      central - cut,
      true,
    )
    return bytes
  },
  'has no end record': (a) => own(a.subarray(0, a.length - 10)),
  'has a directory outside the file': (a) => {
    const bytes = own(a)
    new DataView(bytes.buffer).setUint32(
      bytes.length - 22 + 16,
      a.length + 1000,
      true,
    )
    return bytes
  },
  'has an entry outside the file': (a) => {
    const bytes = own(a)
    const view = new DataView(bytes.buffer)
    view.setUint32(centralDirectory(view) + 42, a.length + 1000, true)
    return bytes
  },
  'is encrypted': (a) => alter(a, { flags: 1 }),
  'uses an unknown compression': (a) => alter(a, { method: 12 }),
  'uses ZIP64': (a) => {
    const bytes = own(a)
    const view = new DataView(bytes.buffer)
    view.setUint32(centralDirectory(view) + 24, 0xffffffff, true)
    return bytes
  },
  'has another name in the local header': (a) => {
    const bytes = own(a)
    bytes[LOCAL_NAME] = 'x'.charCodeAt(0)
    return bytes
  },
  'spans several disks': (a) => {
    const bytes = own(a)
    new DataView(bytes.buffer).setUint16(bytes.length - 22 + 4, 1, true)
    return bytes
  },
}

// Megabytes of spaces around a small project, a few kilobytes when compressed.
export function expandingArchive(megabytes: number, declared?: number): Bytes {
  const padding = new Uint8Array(megabytes * 1024 * 1024).fill(32)
  const archive = archiveOf(padding)
  return declared === undefined
    ? archive
    : alter(archive, { size: () => declared })
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

function chunk(type: string, data: Uint8Array): Bytes {
  const bytes = new Uint8Array(12 + data.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, data.length)
  bytes.set(strToU8(type), 4)
  bytes.set(data, 8)
  view.setUint32(8 + data.length, crc32(bytes.subarray(4, 8 + data.length)))
  return bytes
}

function header(width: number, height: number, interlace = 0) {
  const data = new Uint8Array(13)
  const view = new DataView(data.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  data.set([8, 6, 0, 0, interlace], 8)
  return data
}

// Unfiltered RGBA rows with a different colour in every pixel.
export function pixelRows(width: number, height: number): Bytes {
  const stride = 1 + width * 4
  const rows = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      rows.set(
        [(x * 37) & 255, (y * 59) & 255, (x * y * 13) & 255, 255],
        y * stride + 1 + x * 4,
      )
  return rows
}

function join(...parts: Uint8Array[]): Bytes {
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.length
  }
  return bytes
}

const url = (bytes: Uint8Array) =>
  'data:image/png;base64,' + Buffer.from(bytes).toString('base64')

function png(
  width: number,
  height: number,
  compressed: Uint8Array,
  interlace = 0,
): Bytes {
  return join(
    new Uint8Array(SIGNATURE),
    chunk('IHDR', header(width, height, interlace)),
    chunk('IDAT', compressed),
    chunk('IEND', new Uint8Array(0)),
  )
}

export const pngUrl = (width: number, height: number) =>
  url(png(width, height, zlibSync(pixelRows(width, height))))

function flip(bytes: Uint8Array, at: number) {
  const copy = own(bytes)
  copy[at] ^= 1
  return copy
}

function changedPixels(change: (compressed: Bytes) => Uint8Array) {
  return (width: number, height: number) =>
    url(png(width, height, change(own(zlibSync(pixelRows(width, height))))))
}

// Every image keeps correct chunk checksums and dimensions; only its pixel data is
// wrong.
export const imagesWithWrongPixels: Record<
  string,
  (width: number, height: number) => string
> = {
  'too few rows': (w, h) =>
    url(png(w, h, zlibSync(pixelRows(w, Math.floor(h / 2))))),
  'too many rows': (w, h) => url(png(w, h, zlibSync(pixelRows(w, h * 2)))),
  'cut pixel data': changedPixels((c) => c.subarray(0, c.length >> 1)),
  'a flipped bit in the pixel data': changedPixels((c) =>
    flip(c, c.length >> 1),
  ),
  'random pixel data': changedPixels((c) =>
    c.map((_, i) => (i * 167 + 91) & 255),
  ),
  'empty pixel data': changedPixels(() => new Uint8Array(0)),
  'an invalid row filter': (w, h) => {
    const rows = pixelRows(w, h)
    rows[(h >> 1) * (1 + w * 4)] = 9
    return url(png(w, h, zlibSync(rows)))
  },
  'a wrong checksum of the pixels': changedPixels((c) => flip(c, c.length - 1)),
}

export const brokenImages: Record<
  string,
  (width: number, height: number) => string
> = {
  'invalid base64': (w, h) => pngUrl(w, h).slice(0, -4) + '!!!!',
  'a space in the base64': (w, h) => {
    const image = pngUrl(w, h)
    return image.slice(0, 200) + '    ' + image.slice(200)
  },
  'missing base64 padding': () => 'data:image/png;base64,AAA',
  'a wrong signature': (w, h) =>
    url(flip(png(w, h, zlibSync(pixelRows(w, h))), 1)),
  'another size': (w, h) => pngUrl(w + 1, h),
  'a cut file': (w, h) => {
    const file = png(w, h, zlibSync(pixelRows(w, h)))
    return url(file.subarray(0, file.length >> 1))
  },
  'a flipped bit': (w, h) => {
    const file = png(w, h, zlibSync(pixelRows(w, h)))
    return url(flip(file, file.length >> 1))
  },
  'no end marker': (w, h) => {
    const file = png(w, h, zlibSync(pixelRows(w, h)))
    return url(file.subarray(0, file.length - 12))
  },
  'data after the end': (w, h) =>
    url(join(png(w, h, zlibSync(pixelRows(w, h))), new Uint8Array(5))),
  // Ends with the right checksum, so only the needless data gives it away.
  'much data after the last row': (w, h) => {
    const rows = zlibSync(pixelRows(w, h))
    const data = join(rows, new Uint8Array(1024 * 1024), rows.subarray(-4))
    return url(png(w, h, data))
  },
  interlacing: (w, h) => url(png(w, h, zlibSync(pixelRows(w, h)), 1)),
  ...imagesWithWrongPixels,
}

export function sampleProject(
  change: Partial<DrawingDocument> = {},
): DrawingDocument {
  return {
    version: 1,
    id: 'sample',
    title: 'Sample',
    width: 24,
    height: 16,
    layers: [
      {
        id: 'layer',
        name: 'Layer 1',
        visible: true,
        opacity: 1,
        png: pngUrl(24, 16),
      },
    ],
    ...change,
  }
}
