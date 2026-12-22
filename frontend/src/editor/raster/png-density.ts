export function density(dpi: number) {
  const value = Math.round(dpi / 0.0254)
  return value >= 1 && value <= 0xffffffff ? value : null
}

// Add the selected print density to the browser encoder's PNG. Only rewrite
// metadata chunks before IDAT. The compressed pixels are left untouched.
export async function withDensity(file: Blob, dpi: number): Promise<Blob> {
  const pixelsPerMeter = density(dpi)
  if (!pixelsPerMeter)
    throw Error('Resolution is outside the PNG density range')
  const chunk = new Uint8Array(21)
  const fields = new DataView(chunk.buffer)
  fields.setUint32(0, 9)
  chunk.set([112, 72, 89, 115], 4) // pHYs
  fields.setUint32(8, pixelsPerMeter)
  fields.setUint32(12, pixelsPerMeter)
  chunk[16] = 1
  let crc = 0xffffffff
  for (const byte of chunk.subarray(4, 17)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  fields.setUint32(17, ~crc)
  let offset = 33 // signature and IHDR
  while (offset + 12 <= file.size) {
    const header = new DataView(
      await file.slice(offset, offset + 8).arrayBuffer(),
    )
    const type = header.getUint32(4)
    const next = offset + 12 + header.getUint32(0)
    if (type === 0x70485973 || type === 0x49444154) {
      const tail = type === 0x70485973 ? next : offset
      return new Blob([file.slice(0, offset), chunk, file.slice(tail)], {
        type: 'image/png',
      })
    }
    offset = next
  }
  throw Error('Could not read encoded PNG')
}
