// Finds and unpacks the one entry of a project archive. This is not a general ZIP
// reader: everything Inkspace never writes is refused.
import { Inflate, strFromU8 } from 'fflate'
import { crc32 } from '../../editor/raster/crc32'
import {
  PROJECT_ENTRY,
  ProjectFileError,
  type ArchiveLimits,
} from './project-archive'

const END_RECORD = 0x06054b50
const DIRECTORY_RECORD = 0x02014b50
const LOCAL_RECORD = 0x04034b50
const END_BYTES = 22
const DIRECTORY_BYTES = 46
const LOCAL_BYTES = 30
const MAX_COMMENT_BYTES = 0xffff
// Far more than a project needs, and small enough to read at once.
const MAX_DIRECTORY_BYTES = 1024 * 1024
// Marks a value that is kept in a ZIP64 record instead.
const ELSEWHERE_16 = 0xffff
const ELSEWHERE_32 = 0xffffffff

const ENCRYPTED = 1 | (1 << 6) | (1 << 13)
const SIZES_AFTER_DATA = 1 << 3
const STORED = 0
const DEFLATED = 8

const READ_BYTES = 256 * 1024
// One piece can expand about 1,032 times before its output can be counted.
export const INPUT_PIECE_BYTES = 4 * 1024
// The decompressor keeps input until it can use it, 64 KiB at most. Input beyond
// that without output comes after the end of the data.
export const MAX_IDLE_BYTES = 128 * 1024

export const BROKEN_ARCHIVE =
  'Unable to read this project archive. The file may be incomplete or damaged.'
const NO_PROJECT = 'This file is not a valid Inkspace project.'

export function tooLarge(limits: ArchiveLimits) {
  const [archive, entry] = [limits.archiveBytes, limits.entryBytes].map(
    (bytes) => Math.floor(bytes / 1024 / 1024),
  )
  return new ProjectFileError(
    `This project is larger than Inkspace can open (${archive} MiB, or ${entry} MiB unpacked).`,
  )
}
const broken = () => new ProjectFileError(BROKEN_ARCHIVE)

// The request that wanted the file was cancelled or replaced.
export class ReadingStopped extends Error {}
export function stopUnless(current: () => boolean) {
  if (!current()) throw new ReadingStopped('Reading was cancelled')
}

interface ProjectEntry {
  offset: number
  method: number
  compressedSize: number
  size: number
  crc: number
}

async function readView(file: Blob, start: number, end: number) {
  if (start < 0 || end > file.size || start > end) throw broken()
  return new DataView(await file.slice(start, end).arrayBuffer())
}
const nameAt = (view: DataView, offset: number, length: number) =>
  strFromU8(new Uint8Array(view.buffer, offset, length))

async function findDirectory(file: Blob) {
  const start = Math.max(0, file.size - END_BYTES - MAX_COMMENT_BYTES)
  const tail = await readView(file, start, file.size)
  for (let at = tail.byteLength - END_BYTES; at >= 0; at--) {
    if (tail.getUint32(at, true) !== END_RECORD) continue
    // The record and its comment must fill the rest of the file.
    if (at + END_BYTES + tail.getUint16(at + 20, true) !== tail.byteLength)
      continue
    const disks = tail.getUint32(at + 4, true)
    const entriesHere = tail.getUint16(at + 8, true)
    const entries = tail.getUint16(at + 10, true)
    const size = tail.getUint32(at + 12, true)
    const offset = tail.getUint32(at + 16, true)
    if (
      disks !== 0 ||
      entriesHere !== entries ||
      entries === ELSEWHERE_16 ||
      size === ELSEWHERE_32 ||
      offset === ELSEWHERE_32 ||
      size > MAX_DIRECTORY_BYTES ||
      offset + size > start + at
    )
      throw broken()
    return { entries, offset, size }
  }
  throw broken()
}

async function findProject(file: Blob): Promise<ProjectEntry> {
  const directory = await findDirectory(file)
  const view = await readView(
    file,
    directory.offset,
    directory.offset + directory.size,
  )
  let found: (ProjectEntry & { flags: number; header: number }) | null = null
  let at = 0
  for (let i = 0; i < directory.entries; i++) {
    if (
      at + DIRECTORY_BYTES > view.byteLength ||
      view.getUint32(at, true) !== DIRECTORY_RECORD
    )
      throw broken()
    const nameBytes = view.getUint16(at + 28, true)
    const next =
      at +
      DIRECTORY_BYTES +
      nameBytes +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true)
    if (next > view.byteLength) throw broken()
    if (nameAt(view, at + DIRECTORY_BYTES, nameBytes) === PROJECT_ENTRY) {
      if (found) throw broken()
      found = {
        flags: view.getUint16(at + 8, true),
        method: view.getUint16(at + 10, true),
        crc: view.getUint32(at + 16, true),
        compressedSize: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        header: view.getUint32(at + 42, true),
        offset: 0,
      }
      if (view.getUint16(at + 34, true) !== 0) throw broken()
    }
    at = next
  }
  if (!found) throw new ProjectFileError(NO_PROJECT)
  if (
    found.flags & ENCRYPTED ||
    ![STORED, DEFLATED].includes(found.method) ||
    [found.compressedSize, found.size, found.header].includes(ELSEWHERE_32)
  )
    throw broken()

  const local = await readView(file, found.header, found.header + LOCAL_BYTES)
  const nameBytes = local.getUint16(26, true)
  const nameEnd = found.header + LOCAL_BYTES + nameBytes
  const name = await readView(file, found.header + LOCAL_BYTES, nameEnd)
  const localFlags = local.getUint16(6, true)
  const sizesDiffer =
    !(localFlags & SIZES_AFTER_DATA) &&
    (local.getUint32(18, true) !== found.compressedSize ||
      local.getUint32(22, true) !== found.size)
  if (
    local.getUint32(0, true) !== LOCAL_RECORD ||
    localFlags & ENCRYPTED ||
    local.getUint16(8, true) !== found.method ||
    nameAt(name, 0, nameBytes) !== PROJECT_ENTRY ||
    sizesDiffer
  )
    throw broken()
  const offset = nameEnd + local.getUint16(28, true)
  if (
    offset + found.compressedSize > directory.offset ||
    (found.method === STORED && found.compressedSize !== found.size)
  )
    throw broken()
  return { ...found, offset }
}

// Passes the unpacked project to `output` in pieces and returns whether its checksum
// is right. Sizes named in the file are not trusted: the real output is counted, and
// unpacking stops as soon as it passes the limit or the named size.
export async function unpackEntry(
  file: Blob,
  limits: ArchiveLimits,
  output: (piece: Uint8Array) => void,
  current: () => boolean,
): Promise<{ checksumMatches: boolean }> {
  if (file.size > limits.archiveBytes) throw tooLarge(limits)
  const entry = await findProject(file)
  if (entry.size > limits.entryBytes) throw tooLarge(limits)

  let size = 0
  let crc = 0
  let idle = 0
  function count(piece: Uint8Array) {
    if (!piece.length) return
    idle = 0
    size += piece.length
    if (size > limits.entryBytes) throw tooLarge(limits)
    if (size > entry.size) throw broken()
    crc = crc32(piece, crc)
    output(piece)
  }
  const inflate = entry.method === DEFLATED ? new Inflate(count) : null

  const end = entry.offset + entry.compressedSize
  for (let at = entry.offset; at < end; at += READ_BYTES) {
    stopUnless(current)
    const block = new Uint8Array(
      await file.slice(at, Math.min(end, at + READ_BYTES)).arrayBuffer(),
    )
    for (let i = 0; i < block.length; i += INPUT_PIECE_BYTES) {
      const piece = block.subarray(i, i + INPUT_PIECE_BYTES)
      idle += piece.length
      if (!inflate) count(piece)
      else
        try {
          inflate.push(piece)
        } catch (error) {
          throw error instanceof ProjectFileError ? error : broken()
        }
      if (idle > MAX_IDLE_BYTES) throw broken()
    }
  }
  try {
    // Fails when the compressed data is incomplete.
    inflate?.push(new Uint8Array(0), true)
  } catch (error) {
    throw error instanceof ProjectFileError ? error : broken()
  }
  if (size !== entry.size) throw broken()
  return { checksumMatches: crc === entry.crc }
}
