const PHYS = 0x70485973 // The chunk type 'pHYs', which holds the density.
const IDAT = 0x49444154
const SIGNATURE_AND_HEADER_BYTES = 33
const METERS_PER_INCH = 0.0254

// Null when the value does not fit the PNG field.
export function toPixelsPerMeter(dpi: number) {
  const value = Math.round(dpi / METERS_PER_INCH)
  return value >= 1 && value <= 0xffffffff ? value : null
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return ~crc
}

function densityChunk(pixelsPerMeter: number) {
  const chunk = new Uint8Array(21)
  const fields = new DataView(chunk.buffer)
  fields.setUint32(0, 9)
  fields.setUint32(4, PHYS)
  fields.setUint32(8, pixelsPerMeter)
  fields.setUint32(12, pixelsPerMeter)
  chunk[16] = 1 // The unit is the meter.
  fields.setUint32(17, crc32(chunk.subarray(4, 17)))
  return chunk
}

// Browsers encode PNG files without a density, so it is added afterwards. The
// pixel data is not touched.
export async function withDensity(file: Blob, dpi: number): Promise<Blob> {
  const pixelsPerMeter = toPixelsPerMeter(dpi)
  if (!pixelsPerMeter)
    throw Error('Resolution is outside the PNG density range')
  const chunk = densityChunk(pixelsPerMeter)
  let offset = SIGNATURE_AND_HEADER_BYTES
  while (offset + 12 <= file.size) {
    const header = new DataView(
      await file.slice(offset, offset + 8).arrayBuffer(),
    )
    const type = header.getUint32(4)
    const next = offset + 12 + header.getUint32(0)
    if (type === PHYS || type === IDAT) {
      const tail = type === PHYS ? next : offset
      return new Blob([file.slice(0, offset), chunk, file.slice(tail)], {
        type: 'image/png',
      })
    }
    offset = next
  }
  throw Error('Could not read encoded PNG')
}
