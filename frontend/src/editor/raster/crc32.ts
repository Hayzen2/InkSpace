const TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++)
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})

// The checksum of PNG chunks and ZIP entries. Pass the last result as `previous` to
// continue it over data that arrives in pieces.
export function crc32(bytes: Uint8Array, previous = 0) {
  let crc = ~previous
  for (let i = 0; i < bytes.length; i++)
    crc = (crc >>> 8) ^ TABLE[(crc ^ bytes[i]) & 255]
  return ~crc >>> 0
}
