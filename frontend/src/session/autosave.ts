// Decides when and what the editor writes to local storage for the open
// document. Kept free of Vue and the DOM so the ordering rules can be
// tested with a real engine and fake storage.
import type { EngineState, Integrity } from '../editor/engine/drawing-engine'
import type { DocumentMeta } from '../editor/document/document-state'
import type { DrawingDocument } from '../editor/document/drawing-document'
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
  // The document this save was meant for is no longer open.
  | 'superseded'

export function createAutosaver(deps: {
  engine(): AutosaveEngine | undefined
  queue: SaveQueue
  write(data: DrawingDocument, preview: string | undefined): Promise<void>
  status: AutosaveStatus
}) {
  let inFlight: {
    session: number
    revision: number
    promise: Promise<SaveOutcome>
  } | null = null

  // `forSession` is the document session the save was due for, such as
  // the one current when an autosave timer was set.
  async function save(forSession?: number): Promise<SaveOutcome> {
    const engine = deps.engine()
    if (!engine || engine.disposed || engine.state() === 'empty') return 'clean'
    const session = engine.session()
    if (forSession !== undefined && forSession !== session) return 'superseded'
    const id = engine.meta()?.id
    // A save that comes due mid-stroke or mid-undo waits instead of failing,
    // but only writes if the same document is still open afterwards.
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
    const revision = status.revision()
    if (
      inFlight &&
      inFlight.session === session &&
      inFlight.revision === revision
    )
      return inFlight.promise
    // Snapshot, identity and sequence number are taken together, with no
    // await in between, so they always describe the same state.
    const data = engine.serialize()
    if (data.id !== id) return 'superseded'
    const preview = engine.preview()
    const seq = deps.queue.nextSeq()
    status.setStatus('Saving…')
    const stillCurrent = () =>
      !engine.disposed &&
      engine.session() === session &&
      status.revision() === revision
    const promise = (async (): Promise<SaveOutcome> => {
      let result: WriteResult
      try {
        result = await deps.queue.enqueue({
          id: data.id,
          seq,
          write: () => deps.write(data, preview),
        })
      } catch (error) {
        if (stillCurrent()) status.setStatus('Save failed')
        throw error
      }
      if (result === 'written' && stillCurrent()) {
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
