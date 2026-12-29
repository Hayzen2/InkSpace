import { describe, expect, it } from 'vitest'
import { unpackEntry } from '../archive-directory'
import { blobOf, expandingArchive } from '../../test-support/project-samples'

const MiB = 1024 * 1024

describe('unpacking', () => {
  // The archive claims little, so only the counted output can stop it.
  it.each([1, 3])(
    'stops an entry that expands past %d MiB within one input piece',
    async (limit) => {
      const file = blobOf(expandingArchive(24, limit * MiB))
      let output = 0
      await expect(
        unpackEntry(
          file,
          { archiveBytes: MiB, entryBytes: limit * MiB },
          (piece) => (output += piece.length),
          () => true,
        ),
      ).rejects.toThrow()
      // 4 KiB of input can become at most about 4 MiB.
      expect(output).toBeLessThanOrEqual((limit + 4.2) * MiB)
    },
  )
})
