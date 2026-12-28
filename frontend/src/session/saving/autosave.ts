import type { DrawingDocument } from '../../editor/document/drawing-document'
import type { DocumentBinding } from '../documents/document-binding'
import {
  noteOwner,
  sameContent,
  type Owner,
  type SavedDocument,
} from '../documents/document-owner'
import type { SavePreparation } from './save-preparation'
import type { SaveQueue, WriteResult } from './save-queue'

export const AUTOSAVE_PAUSED = 'Autosave paused'
export const UNSAVED = 'Unsaved'
export const SAVING = 'Saving…'
export const SAVED = 'Saved locally'
export const SAVE_FAILED = 'Save failed'

export type SaveOutcome =
  | WriteResult
  // Nothing to write: the document is closed or has no unsaved change.
  | 'clean'
  // Writes are paused because the document may be damaged.
  | 'paused'
  // The stored project was changed or deleted elsewhere, so nothing was written.
  | 'refused'
  // An earlier write has no answer yet. Newer changes are saved once it has one.
  | 'unanswered'
  // Dropped before its write started: the document was closed or continues as another
  // project, or automatic saving was turned off.
  | 'superseded'

// The images of a snapshot, for the memory figures. Layers and undo steps usually
// share them.
export const imagesOf = (data: DrawingDocument) =>
  data.layers.flatMap((layer) => layer.png || [])

// Until its turn, a save is only this note. Further changes join it, and nothing is
// copied for it.
interface SaveRequest {
  binding: DocumentBinding
  // Asked for by the app, not by the user.
  automatic: boolean
  dropped: boolean
  reported: boolean
  promise: Promise<SaveOutcome>
}

interface RunningSave {
  request: SaveRequest
  owner: Owner
  images: string[]
}

// Saves one document session. The snapshot is taken when the project has its turn and
// a place for packing is free, so it always holds the latest content and title.
export function createAutosaver<Content>(
  document: SavedDocument,
  deps: {
    queue: SaveQueue
    preparation: SavePreparation
    pack(data: DrawingDocument, preview: string | undefined): Promise<Content>
    write(content: Content, owner: Owner): Promise<void>
    // Receives the failure of a save that nobody is waiting for.
    report?(error: unknown): void
  },
) {
  const { editor } = document
  let waiting: SaveRequest | null = null
  let running: RunningSave | null = null

  // Why a request ends without a snapshot, or null.
  function endedEarly(request: SaveRequest): SaveOutcome | null {
    const { binding } = request
    if (binding.refused) return 'refused'
    if (request.dropped || wasLeft(binding)) return 'superseded'
    if (editor.integrity === 'suspect') return 'paused'
    return document.dirty ? null : 'clean'
  }
  const wasLeft = (binding: DocumentBinding) =>
    editor.closed || !binding.open || document.binding !== binding

  function failed(owner: Owner, error: unknown) {
    if (!sameContent(owner)) return
    document.progress = SAVE_FAILED
    document.failure = (error as Error).message
  }

  async function prepare(request: SaveRequest) {
    for (;;) {
      const prepared = await deps.preparation.run(async () => {
        const ended = endedEarly(request)
        if (ended) return ended
        if (editor.busy) return 'busy'
        // Do not await between the checks and the snapshot.
        const owner = noteOwner(document)
        waiting = null
        running = { request, owner, images: [] }
        document.progress = SAVING
        try {
          const data = editor.serialize()
          running.images = imagesOf(data)
          return { owner, content: await deps.pack(data, editor.preview()) }
        } catch (error) {
          failed(owner, error)
          throw error
        } finally {
          running.images = []
        }
      })
      if (prepared !== 'busy') return prepared
      // The place went to the next document. Ask again after the stroke or undo.
      await editor.whenIdle()
    }
  }

  async function takeTurn(request: SaveRequest): Promise<SaveOutcome> {
    const { binding } = request
    const prepared = await prepare(request)
    if (typeof prepared === 'string') return prepared
    const { owner, content } = prepared
    if (binding.refused) return 'refused'
    // Its write has not started, so it ends with the document.
    if (wasLeft(binding)) return 'superseded'
    try {
      await deps.write(content, owner)
    } catch (error) {
      failed(owner, error)
      throw error
    }
    if (binding.refused) return 'refused'
    // A warning about damage outlives a snapshot from before it.
    if (sameContent(owner) && editor.integrity !== 'suspect') {
      document.dirty = false
      document.progress = SAVED
    }
    return 'written'
  }

  async function perform(request: SaveRequest): Promise<SaveOutcome> {
    let outcome: SaveOutcome = 'skipped'
    try {
      await deps.queue.enqueue({
        id: request.binding.projectId,
        seq: deps.queue.nextSeq(),
        async write() {
          outcome = await takeTurn(request)
        },
      })
      return outcome
    } finally {
      if (waiting === request) waiting = null
      if (running?.request === request) running = null
    }
  }

  function ask(automatic: boolean): SaveRequest {
    if (waiting) {
      waiting.automatic &&= automatic
      return waiting
    }
    const request = {
      binding: document.binding,
      automatic,
      dropped: false,
      reported: false,
    } as SaveRequest
    waiting = request
    request.promise = perform(request)
    return request
  }

  async function save(
    options: { automatic?: boolean } = {},
  ): Promise<SaveOutcome> {
    const { automatic = false } = options
    const { binding } = document
    if (wasLeft(binding)) return 'clean'
    if (!document.dirty && editor.busy) {
      // The stroke being drawn is a change, too.
      await editor.whenIdle()
      if (wasLeft(binding)) return 'superseded'
    }
    if (!document.dirty) return 'clean'
    if (editor.integrity === 'suspect') {
      document.progress = AUTOSAVE_PAUSED
      return 'paused'
    }
    if (binding.refused) return 'refused'
    const captured = running && sameContent(running.owner) ? running : null
    if (!binding.unanswered)
      return captured ? captured.request.promise : ask(automatic).promise
    if (!captured) {
      const request = ask(automatic)
      if (!request.reported) {
        request.reported = true
        request.promise.catch((error: unknown) => {
          if (!wasLeft(binding)) deps.report?.(error)
        })
      }
    }
    return 'unanswered'
  }

  return {
    save,
    // Ends a request whose snapshot was not taken yet.
    drop(which: 'automatic' | 'all' = 'all') {
      if (!waiting || (which === 'automatic' && !waiting.automatic)) return
      waiting.dropped = true
      waiting = null
    },
    // Whether a save is requested, prepared or waiting for storage.
    get pending() {
      return !!(waiting || running)
    },
    // Resolves when none is, whatever became of it.
    async settled() {
      while (waiting || running)
        await (running?.request ?? waiting)!.promise.catch(() => {})
    },
    snapshotImages: () => running?.images ?? [],
  }
}
export type Autosaver = ReturnType<typeof createAutosaver>
