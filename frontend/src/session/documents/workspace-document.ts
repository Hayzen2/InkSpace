import { reactive, shallowReactive } from 'vue'
import type {
  DocumentChange,
  DocumentMeta,
} from '../../editor/document/document-state'
import type { DrawingDocument } from '../../editor/document/drawing-document'
import type { EngineDocument } from '../../editor/engine/engine-document'
import { steadyBytes } from '../../editor/raster/memory-budget'
import type {
  ChangeResult,
  ProjectEntry,
  Seen,
} from '../../persistence/storage/project-storage'
import {
  AUTOSAVE_PAUSED,
  createAutosaver,
  SAVE_FAILED,
  SAVED,
  UNSAVED,
  type SaveOutcome,
} from '../saving/autosave'
import {
  bindDocument,
  watchAnswer,
  type DocumentBinding,
} from './document-binding'
import type { Owner, SavedDocument } from './document-owner'
import { createCopier, type CopyOutcome } from '../saving/save-as-copy'
import type { SavePreparation } from '../saving/save-preparation'
import type { SaveQueue } from '../saving/save-queue'
import { createThumbnailRepair } from '../saving/thumbnail-repair'
import type { Size } from '../../editor/geometry'
import {
  afterBounds,
  type ViewState,
} from '../../editor/viewport/view-transform'

const AUTOSAVE_DELAY_MS = 1200
// Bytes the document has in use while it is shown.
export const bytesOf = ({ editor, meta }: WorkspaceDocument) =>
  steadyBytes({
    width: meta.width,
    height: meta.height,
    layers: editor.content.layers.length,
  }) + editor.history.keptBytes()

export const LOCAL_ONLY = 'Local only'

export interface DocumentView extends ViewState {
  // Whether the canvas was fitted into the viewport once.
  fitted: boolean
}

export interface WorkspaceServices<Content> {
  queue: SaveQueue
  preparation: SavePreparation
  // Whether changes are saved by themselves.
  autosaves(): boolean
  pack(data: DrawingDocument, preview: string | undefined): Promise<Content>
  write(content: Content, owner: Owner): Promise<void>
  storeCopy(content: Content, seen: Seen | null): Promise<ChangeResult>
  isNewerDatabase(): boolean
  measure(url: string): Promise<Size | null>
  storeThumbnail(seen: Seen, preview: string): Promise<unknown>
  // Receives the failure of a save that nobody is waiting for.
  report(error: unknown, document: WorkspaceDocument): void
  // Continues as another project now.
  copied?(document: WorkspaceDocument): void
}

// One session of an open document: everything the tab needs beside the pixels. Each
// session has its own timer, saves, copy and repair, so they end with it.
export interface WorkspaceDocument extends SavedDocument {
  // Names the tab. It stays when the tab shows a newer version of its project.
  readonly key: number
  readonly editor: EngineDocument
  meta: DocumentMeta
  // A layer may hold wrong pixels, so nothing is saved.
  damaged: boolean
  cloudStatus: string
  readonly view: DocumentView
  // The content changed.
  changed(change?: DocumentChange): void
  save(): Promise<SaveOutcome>
  // Saves unsaved changes without waiting for the timer, if that is turned on.
  autosave(): void
  // Ends what the app asked for by itself.
  stopAutosave(): void
  // The screen may show a damaged layer. The stored copy stays as it is.
  markDamaged(): void
  // The stored project was changed or deleted elsewhere: saving could only be refused.
  stopSaving(): void
  // The project was renamed in storage. Unsaved changes stay unsaved.
  adoptRename(entry: ProjectEntry): void
  saveAsCopy(): Promise<CopyOutcome>
  repairThumbnail(entry: ProjectEntry): Promise<void>
  // Whether a save or copy is requested, prepared or waiting for storage. Not for
  // components: it does not cause an update.
  isPending(): boolean
  settled(): Promise<void>
  // For the memory figures.
  snapshotImages(): string[]
  // The document was closed, or a newer version took its place.
  leave(): void
}

export function createWorkspaceDocument<Content>(
  key: number,
  editor: EngineDocument,
  // The project this browser already has exactly as it was opened, or null.
  stored: ProjectEntry | null,
  services: WorkspaceServices<Content>,
): WorkspaceDocument {
  const bind = (entry: ProjectEntry | null): DocumentBinding =>
    shallowReactive(bindDocument(editor.meta().id, editor.session, entry))

  // Only small values: pixels and images never live in Vue state.
  const state = shallowReactive({
    key,
    editor,
    binding: bind(stored),
    revision: 0,
    dirty: !stored,
    progress: stored ? SAVED : UNSAVED,
    failure: '',
    meta: editor.meta(),
    damaged: false,
    cloudStatus: LOCAL_ONLY,
    view: reactive({
      zoom: 100,
      x: 0,
      y: 0,
      rotation: 0,
      mirrorX: false,
      mirrorY: false,
      fitted: false,
    }),
  })
  let timer: ReturnType<typeof setTimeout> | undefined

  const saver = createAutosaver(state, {
    ...services,
    report: (error) => services.report(error, document),
  })
  const copier = createCopier(state, {
    ...services,
    save: (content, seen) =>
      watchAnswer(state.binding, services.storeCopy(content, seen)),
    adopted(entry, current) {
      leaveProject()
      state.binding = bind(entry)
      state.dirty = false
      state.progress = SAVED
      state.cloudStatus = LOCAL_ONLY
      if (!current) changed()
      services.copied?.(document)
    },
  })
  const repairThumbnail = createThumbnailRepair(state, {
    ...services,
    store: services.storeThumbnail,
  })

  function stopSaving() {
    clearTimeout(timer)
    saver.drop()
  }
  // Saves for the earlier project end here, except a write that has started.
  function leaveProject() {
    stopSaving()
    state.binding.open = false
  }

  function autosave() {
    clearTimeout(timer)
    if (!services.autosaves() || !state.dirty || state.binding.refused) return
    const { binding } = state
    saver.save({ automatic: true }).catch((error: unknown) => {
      // The document may continue as a copy, which this save was not for.
      if (state.binding === binding) services.report(error, document)
    })
  }

  // Set while the document takes a title that is stored already.
  let adopting = false
  function changed(change?: DocumentChange) {
    state.revision++
    // In the same step as the new size, so what was kept never moves on the screen.
    if (change?.kind === 'bounds')
      Object.assign(
        state.view,
        afterBounds(state.view, state.meta, change.bounds),
      )
    state.meta = editor.meta()
    if (adopting) return
    state.dirty = true
    state.progress = UNSAVED
    clearTimeout(timer)
    if (services.autosaves() && !state.binding.refused)
      timer = setTimeout(autosave, AUTOSAVE_DELAY_MS)
  }

  const document: WorkspaceDocument = Object.assign(state, {
    changed,
    save() {
      clearTimeout(timer)
      return saver.save()
    },
    autosave,
    stopAutosave() {
      clearTimeout(timer)
      saver.drop('automatic')
    },
    markDamaged() {
      clearTimeout(timer)
      state.damaged = true
      state.dirty = true
    },
    stopSaving,
    adoptRename({ id, revision, title }: ProjectEntry) {
      state.binding.seen = { id, revision }
      adopting = true
      try {
        editor.updateMeta({ title })
      } finally {
        adopting = false
      }
    },
    saveAsCopy: copier.copy,
    repairThumbnail,
    isPending: () => saver.pending || copier.pending,
    async settled() {
      await Promise.all([saver.settled(), copier.settled()])
    },
    snapshotImages: () => [
      ...saver.snapshotImages(),
      ...copier.snapshotImages(),
    ],
    leave: leaveProject,
  })
  return document
}

// A lasting problem hides the progress of single saves. Damage comes first, because it
// also rules out saving a copy.
export function statusOf(document: WorkspaceDocument) {
  const { binding } = document
  if (document.damaged) return AUTOSAVE_PAUSED
  if (binding.refused)
    return binding.current ? 'Changed in another tab' : 'Project deleted'
  if (binding.unanswered) return 'Storage is not responding'
  return document.progress
}

// For the tabs and the document list.
export function stateText(document: WorkspaceDocument) {
  const { binding } = document
  if (document.damaged) return 'a layer may be damaged'
  if (binding.refused)
    return binding.current ? 'changed in another tab' : 'project deleted'
  if (binding.unanswered) return 'storage is not responding'
  if (document.progress === SAVE_FAILED) return 'save failed'
  return document.dirty ? 'unsaved changes' : 'saved'
}

export type DocumentMarker = 'attention' | 'unsaved' | null

export function markerOf(document: WorkspaceDocument): DocumentMarker {
  const { binding } = document
  if (
    document.damaged ||
    binding.refused ||
    binding.unanswered ||
    document.progress === SAVE_FAILED
  )
    return 'attention'
  return document.dirty ? 'unsaved' : null
}
