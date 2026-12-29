// Checks the PNG of one layer without decoding a picture. Browsers show incomplete
// and damaged images without an error, so a successful load proves nothing.
import { Unzlib } from 'fflate'
import { crc32 } from '../../editor/raster/crc32'
import { INPUT_PIECE_BYTES, MAX_IDLE_BYTES } from './archive-directory'

const PREFIX = 'data:image/png;base64,'
// A multiple of four characters, so each slice stands alone.
const SLICE_CHARACTERS = 256 * 1024

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const IHDR = 0x49484452
const IDAT = 0x49444154
const IEND = 0x49454e44
const HEADER_BYTES = 13
// Longest chunk apart from pixel data. Canvas images hold only small ones.
const MAX_EXTRA_BYTES = 1024 * 1024

// Allowed bits per sample and samples per pixel, by colour type.
const COLOUR_TYPES: Record<number, { bits: number[]; samples: number }> = {
  0: { bits: [1, 2, 4, 8, 16], samples: 1 },
  2: { bits: [8, 16], samples: 3 },
  3: { bits: [1, 2, 4, 8], samples: 1 },
  4: { bits: [8, 16], samples: 2 },
  6: { bits: [8, 16], samples: 4 },
}
const LAST_FILTER = 4

class BrokenImage extends Error {}
function ensure(condition: boolean): asserts condition {
  if (!condition) throw new BrokenImage()
}

function decodeBase64(text: string): Uint8Array {
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0
  const binary = atob(text)
  // `atob` skips spaces and accepts missing padding, which shortens the result.
  ensure(text.length % 4 === 0)
  ensure(binary.length === (text.length / 4) * 3 - padding)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

// The checksum at the end of compressed pixel data, over the unpacked rows.
class Adler32 {
  private a = 1
  private b = 0
  add(bytes: Uint8Array) {
    // The sums stay exact for this many bytes between two reductions.
    for (let start = 0; start < bytes.length; start += 4096) {
      const end = Math.min(bytes.length, start + 4096)
      for (let i = start; i < end; i++) {
        this.a += bytes[i]
        this.b += this.a
      }
      this.a %= 65521
      this.b %= 65521
    }
  }
  get value() {
    return this.b * 65536 + this.a
  }
}

// Unpacks the rows, counts them and keeps no pixels.
class PixelRows {
  private size = 0
  // Compressed bytes since the last output. After the end of the data, the
  // decompressor copies all of them again for every piece.
  private idle = 0
  private readonly adler = new Adler32()
  // The last four compressed bytes seen, which hold the stored checksum.
  private tail = 0
  private readonly stream = new Unzlib((piece) => this.check(piece))

  constructor(
    private readonly rowBytes: number,
    private readonly height: number,
  ) {}

  private check(piece: Uint8Array) {
    if (piece.length) this.idle = 0
    const total = this.rowBytes * this.height
    ensure(this.size + piece.length <= total)
    const firstRow = Math.ceil(this.size / this.rowBytes)
    for (
      let i = firstRow * this.rowBytes - this.size;
      i < piece.length;
      i += this.rowBytes
    )
      ensure(piece[i] <= LAST_FILTER)
    this.adler.add(piece)
    this.size += piece.length
  }

  add(bytes: Uint8Array) {
    for (let i = 0; i < bytes.length; i += INPUT_PIECE_BYTES) {
      const piece = bytes.subarray(i, i + INPUT_PIECE_BYTES)
      this.idle += piece.length
      this.stream.push(piece)
      ensure(this.idle <= MAX_IDLE_BYTES)
    }
    for (const byte of bytes.subarray(-4))
      this.tail = ((this.tail << 8) | byte) >>> 0
  }

  finish() {
    // Fails when the compressed data is incomplete.
    this.stream.push(new Uint8Array(0), true)
    ensure(this.size === this.rowBytes * this.height)
    ensure(this.adler.value === this.tail)
  }
}

// Walks the chunks of a PNG that arrives in pieces.
class PngFile {
  private readonly head = new Uint8Array(8)
  private headBytes = 0
  private part: 'signature' | 'chunk' | 'data' | 'checksum' | 'end' =
    'signature'
  private type = 0
  private left = 0
  private crc = 0
  private extra = new Uint8Array(0)
  private rows: PixelRows | null = null
  private pixels: 'before' | 'reading' | 'after' = 'before'

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {}

  add(bytes: Uint8Array) {
    let at = 0
    while (at < bytes.length) {
      ensure(this.part !== 'end')
      const wanted =
        this.part === 'data'
          ? this.left
          : (this.part === 'checksum' ? 4 : 8) - this.headBytes
      const piece = bytes.subarray(at, at + wanted)
      at += piece.length
      if (this.part === 'data') this.addData(piece)
      else {
        this.head.set(piece, this.headBytes)
        this.headBytes += piece.length
        if (piece.length === wanted) {
          this.headBytes = 0
          this.readHead()
        }
      }
    }
  }

  finish() {
    ensure(this.part === 'end')
  }

  private readHead() {
    const view = new DataView(this.head.buffer)
    if (this.part === 'signature') {
      ensure(SIGNATURE.every((byte, i) => this.head[i] === byte))
      this.part = 'chunk'
    } else if (this.part === 'chunk') {
      this.startChunk(view.getUint32(0), view.getUint32(4))
      this.crc = crc32(this.head.subarray(4))
    } else {
      ensure(view.getUint32(0) === this.crc)
      this.endChunk()
    }
  }

  private startChunk(length: number, type: number) {
    ensure(!!this.rows || type === IHDR)
    ensure(!this.rows || type !== IHDR)
    if (type === IDAT) {
      ensure(this.pixels !== 'after')
      this.pixels = 'reading'
    } else {
      ensure(length <= MAX_EXTRA_BYTES)
      if (this.pixels === 'reading') this.pixels = 'after'
    }
    if (type === IHDR) {
      ensure(length === HEADER_BYTES)
      this.extra = new Uint8Array(HEADER_BYTES)
    }
    this.type = type
    this.left = length
    this.part = length ? 'data' : 'checksum'
  }

  private addData(piece: Uint8Array) {
    this.crc = crc32(piece, this.crc)
    if (this.type === IDAT) this.rows!.add(piece)
    else if (this.type === IHDR) this.extra.set(piece, HEADER_BYTES - this.left)
    this.left -= piece.length
    if (!this.left) this.part = 'checksum'
  }

  private endChunk() {
    this.part = 'chunk'
    if (this.type === IHDR) this.readHeader()
    else if (this.type === IEND) {
      ensure(this.pixels !== 'before')
      this.rows!.finish()
      this.part = 'end'
    }
  }

  private readHeader() {
    const view = new DataView(this.extra.buffer)
    ensure(view.getUint32(0) === this.width)
    ensure(view.getUint32(4) === this.height)
    const [bits, type, compression, filter, interlace] = this.extra.subarray(8)
    const colour = COLOUR_TYPES[type]
    ensure(!!colour && colour.bits.includes(bits))
    // Canvas images are never interlaced.
    ensure(compression === 0 && filter === 0 && interlace === 0)
    const rowBits = this.width * colour.samples * bits
    this.rows = new PixelRows(1 + Math.ceil(rowBits / 8), this.height)
  }
}

// Whether the data URL holds one complete PNG of exactly this size. `pause` runs
// between pieces; what it throws stops the check.
export async function isCompleteLayerImage(
  url: string,
  size: { width: number; height: number },
  pause: () => Promise<void>,
): Promise<boolean> {
  if (!url.startsWith(PREFIX)) return false
  const png = new PngFile(size.width, size.height)
  for (let at = PREFIX.length; at < url.length; at += SLICE_CHARACTERS) {
    await pause()
    try {
      png.add(decodeBase64(url.slice(at, at + SLICE_CHARACTERS)))
    } catch {
      return false
    }
  }
  try {
    png.finish()
    return true
  } catch {
    return false
  }
}
