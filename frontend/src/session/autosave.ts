import type { EngineState, Integrity } from '../editor/engine/drawing-engine'
import type { DocumentMeta } from '../editor/document/document-state'
import type { DrawingDocument } from '../editor/document/drawing-document'
import type { DocumentBinding } from './document-binding'
import type { SaveQueue, WriteResult } from './save-queue'

export const AUTOSAVE_PAUSED = 'Autosave paused'

export interface AutosaveEngine {
  readonly disposed: boolean
  state(): EngineState
  whenIdle(): Promise<void>
  integrity(): Integrity
  session(): number
  meta(): DocumentMeta | undefined
  serialize(): DrawingDocument
  preview(): string | undefined
}

export interface AutosaveStatus {
  revision(): number
  dirty(): boolean
  markSaved(): void
  setStatus(text: string): void
}

export type SaveOutcome =
  | WriteResult
  // Nothing to write: no document, or no unsaved change.
  | 'clean'
  // Writes are paused because the document may be damaged.
  | 'paused'
  // The stored project was changed or deleted elsewhere, so nothing was written.
  | 'refused'
  // An earlier write has no answer yet. Newer changes are saved once it has one.
  | 'unanswered'
  // The document this save was meant for is no longer open.
  | 'superseded'

export function createAutosaver(deps: {
  engine(): AutosaveEngine | undefined
  // The stored project of the open document.
  binding?(): DocumentBinding | undefined
  queue: SaveQueue
  write(
    data: DrawingDocument,
    preview: string | undefined,
    binding: DocumentBinding | undefined,
  ): Promise<void>
  status: AutosaveStatus
  // Receives the failure of a save that nobody is waiting for.
  report?(error: unknown): void
}) {
  let inFlight: {
    session: number
    revision: number
    promise: Promise<SaveOutcome>
  } | null = null
  // The snapshot behind the running write. Snapshots are large, so a newer one
  // replaces it at once instead of when its turn comes.
  let waiting: { binding?: DocumentBinding; drop(): void } | null = null
  // Has changes that could not be captured while a write had no answer.
  let behind: DocumentBinding | null = null

  // Saves the changes made while a write had no answer, once it has one.
  function catchUp(binding: DocumentBinding | undefined) {
    if (!binding || behind !== binding || binding.unanswered) return
    behind = null
    if (deps.binding?.() === binding)
      void save().catch((error: unknown) => deps.report?.(error))
  }

  // `forSession` is the document session a timer was set for, so a late autosave
  // never writes another document.
  async function save(forSession?: number): Promise<SaveOutcome> {
    const engine = deps.engine()
    if (!engine || engine.disposed || engine.state() === 'empty') return 'clean'
    const session = engine.session()
    if (forSession !== undefined && forSession !== session) return 'superseded'
    const binding = deps.binding?.()
    if (binding && !binding.open) return 'clean'
    const id = engine.meta()!.id
    // A save during a stroke or undo waits, then checks that the same document is
    // still open.
    while (engine.state() === 'drawing' || engine.state() === 'restoring') {
      await engine.whenIdle()
      if (engine.disposed || engine.session() !== session) return 'superseded'
    }
    const { status } = deps
    if (!status.dirty()) return 'clean'
    if (engine.integrity() === 'suspect') {
      status.setStatus(AUTOSAVE_PAUSED)
      return 'paused'
    }
    if (binding?.refused) return 'refused'
    const revision = status.revision()
    const captured =
      inFlight?.session === session && inFlight.revision === revision
        ? inFlight.promise
        : null
    if (binding?.unanswered) {
      if (!captured) {
        waiting?.drop()
        behind = binding
      }
      return 'unanswered'
    }
    if (captured) return captured
    // Do not await between the snapshot and its sequence number: both must
    // describe the same state.
    const data = engine.serialize()
    if (data.id !== id) return 'superseded'
    let snapshot: { data: DrawingDocument; preview?: string } | null = {
      data,
      preview: engine.preview(),
    }
    const seq = deps.queue.nextSeq()
    status.setStatus('Saving…')
    const stillCurrent = () =>
      !engine.disposed &&
      engine.session() === session &&
      status.revision() === revision
    const promise = (async (): Promise<SaveOutcome> => {
      let result: SaveOutcome
      let written = false
      const own = { binding, drop: () => (snapshot = null) }
      if (waiting && waiting.binding === binding) waiting.drop()
      waiting = own
      try {
        result = await deps.queue.enqueue({
          id,
          seq,
          async write() {
            if (waiting === own) waiting = null
            if (!snapshot || binding?.refused) return
            const { data, preview } = snapshot
            await deps.write(data, preview, binding)
            written = true
          },
        })
        if (binding?.refused) result = 'refused'
        else if (!written) result = 'skipped'
      } catch (error) {
        if (stillCurrent()) status.setStatus('Save failed')
        throw error
      } finally {
        snapshot = null
        catchUp(binding)
      }
      // A warning about damage outlives a snapshot from before it.
      if (
        result === 'written' &&
        stillCurrent() &&
        engine.integrity() !== 'suspect'
      ) {
        status.markSaved()
        status.setStatus('Saved locally')
      }
      return result
    })()
    inFlight = { session, revision, promise }
    try {
      return await promise
    } finally {
      if (inFlight?.promise === promise) inFlight = null
    }
  }

  return { save }
}
