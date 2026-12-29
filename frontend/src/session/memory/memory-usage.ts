import type { DrawingEngine } from '../../editor/engine/drawing-engine'
import type { WorkspaceDocument } from '../documents/workspace-document'

// Known memory beside the rasters, for checks. Nothing depends on it, and it is not
// the memory of the browser.
export function createMemoryUsage(deps: {
  engine(): Pick<DrawingEngine, 'usage'> | undefined
  documents(): readonly Pick<WorkspaceDocument, 'snapshotImages'>[]
}) {
  // Archives that are packed or have no answer from storage, and files that are read.
  const held = { archives: 0, opening: 0 }
  // Pictures used by work that belongs to no save.
  const used = new Set<string[]>()

  return {
    // Counts bytes until the work has ended, also after its document was closed.
    async whileHolding<T>(
      kind: keyof typeof held,
      bytes: number,
      work: () => Promise<T>,
    ): Promise<T> {
      held[kind] += bytes
      try {
        return await work()
      } finally {
        held[kind] -= bytes
      }
    },
    // Counts pictures until the work has ended.
    async whileUsing<T>(images: string[], work: () => Promise<T>): Promise<T> {
      used.add(images)
      try {
        return await work()
      } finally {
        used.delete(images)
      }
    },
    usage() {
      const snapshots = [
        ...deps.documents().flatMap((document) => document.snapshotImages()),
        ...[...used].flat(),
      ]
      return { ...deps.engine()?.usage(snapshots), ...held }
    },
  }
}
