import { computed, ref, shallowRef, watch } from 'vue'
import type {
  DrawingEngine,
  SessionChange,
} from '../editor/engine/drawing-engine'
import {
  CLOSED_MESSAGE,
  type EngineDocument,
} from '../editor/engine/engine-document'
import type { DocumentChange } from '../editor/document/document-state'
import type { DrawingDocument } from '../editor/document/drawing-document'
import { onChangeElsewhere } from '../persistence/storage/project-changes'
import { isNewerDatabase } from '../persistence/storage/project-database'
import {
  packForStorage,
  storage,
  type ChangeResult,
  type ProjectContent,
  type ProjectEntry,
} from '../persistence/storage/project-storage'
import { autosaveEnabled } from '../shared/preferences'
import { quotedTitle } from '../shared/shown-title'
import { imagesOf, UNSAVED } from './saving/autosave'
import { createBoundWriter } from './documents/document-binding'
import type { Owner } from './documents/document-owner'
import { isSafeToClose } from './documents/leave-document'
import { closingHelps, explainRefusal } from './memory/memory-refusal'
import { createMemoryUsage } from './memory/memory-usage'
import { createOpenRequests } from './documents/open-requests'
import { ownWrites } from './project-changes/own-writes'
import { projectNews } from './project-changes/project-news'
import { savePreparation } from './saving/save-preparation'
import { saveQueue } from './saving/save-queue'
import { measureImage } from './saving/thumbnail-repair'
import { createVersionCheck } from './documents/version-check'
import { createWorkspace } from './documents/workspace'
import {
  bytesOf,
  createWorkspaceDocument,
  LOCAL_ONLY,
  statusOf,
  type WorkspaceDocument,
  type WorkspaceServices,
} from './documents/workspace-document'

const NOTICE_MS = 4500

export const engine = shallowRef<DrawingEngine>()
export const workspace = createWorkspace(() => engine.value, {
  checks: import.meta.env.DEV,
})
// What components show comes from this one: only metadata, never pixels.
export const activeDocument = workspace.active

// Counts document changes, for the panels.
export const revision = ref(0)
// Counts other editor changes, such as the active layer, undo availability or another
// document on the canvas.
export const sessionChanges = ref(0)
// Counts changes in canvas memory. Only the New canvas dialog may read it: a
// panel that did would create previews, which change memory again.
export const memoryChanges = ref(0)

export const documentMeta = computed(() => activeDocument.value?.meta)
export const binding = computed(() => activeDocument.value?.binding)
export const saveStatus = computed(() =>
  activeDocument.value ? statusOf(activeDocument.value) : UNSAVED,
)
export const cloudStatus = computed(
  () => activeDocument.value?.cloudStatus ?? LOCAL_ONLY,
)
// Writes without an answer, including those of documents that were closed.
export const unfinishedWrites = ref(0)
// The latest project this tab stored, for the library. The mark tells when it was
// requested (see project-news).
export const lastStored = shallowRef<{ entry: ProjectEntry; mark: number }>()
export const notice = ref('')
// Whether closing documents would solve what the notice says.
export const noticeLeadsToDocuments = ref(false)
// The title of the open dialog, or an empty string.
export const activeDialog = ref('')
// The document that the open dialog is about, whatever becomes active meanwhile.
export const dialogDocument = shallowRef<WorkspaceDocument | null>(null)
watch(
  activeDialog,
  (dialog, before) => {
    if (!dialog) dialogDocument.value = null
    else if (!before) dialogDocument.value = activeDocument.value
  },
  { flush: 'sync' },
)
export const busy = ref(false)

// For explaining a refusal. The active document needs the memory itself.
export const documentsBesideActive = () => ({
  open: workspace.documents.value.length,
  closable: workspace.documents.value.length - 1,
  kept: activeDocument.value ? bytesOf(activeDocument.value) : 0,
})

let noticeTimer: number
export function notify(message: unknown) {
  const error = explainRefusal(message, documentsBesideActive())
  notice.value = error instanceof Error ? error.message : String(error)
  noticeLeadsToDocuments.value = closingHelps(error)
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => (notice.value = ''), NOTICE_MS)
}

// Does nothing while another action is running.
export async function runExclusive(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  try {
    await action()
  } catch (error) {
    notify(error)
  } finally {
    busy.value = false
  }
}

export const openRequests = createOpenRequests({
  engine: () => engine.value,
  busy: () => busy.value,
  setBusy: (on) => (busy.value = on),
  report: notify,
})

// The page warns before it is left while one of these has no answer.
export async function countWrite<T>(write: Promise<T>): Promise<T> {
  unfinishedWrites.value++
  try {
    return await write
  } finally {
    unfinishedWrites.value--
  }
}

export const memory = createMemoryUsage({
  engine: () => engine.value,
  documents: () => workspace.documents.value,
})

// Bytes of the pictures in a snapshot, which are plain text.
export const textLength = (data: DrawingDocument) =>
  imagesOf(data).reduce((length, image) => length + image.length, 0)

function pack(data: DrawingDocument, preview: string | undefined) {
  return memory.whileHolding('archives', textLength(data), () =>
    packForStorage(data, preview),
  )
}

// Tells the library about the result.
export async function saveProject(
  ...args: Parameters<typeof storage.save>
): Promise<ChangeResult> {
  const mark = projectNews.start()
  const result = await memory.whileHolding(
    'archives',
    args[0].file.byteLength,
    () => countWrite(storage.save(...args)),
  )
  if (result.kind === 'stored') lastStored.value = { entry: result.entry, mark }
  return result
}

const isActive = ({ document }: Pick<Owner, 'document'>) =>
  document === activeDocument.value

const writeBound = createBoundWriter<ProjectContent>({
  save: saveProject,
  confirmed: (owner, from, { id, revision }) =>
    ownWrites.confirmed(id, from?.revision, revision, owner),
  refused(owner, { title }) {
    const { open, current } = owner.binding
    const project = isActive(owner) ? 'This project' : quotedTitle(title)
    notify(
      `${project} was ${current ? 'changed' : 'deleted'} in another tab, so your last changes ${
        !open
          ? 'to it were not stored.'
          : isActive(owner)
            ? `are not stored. Select “${statusOf(activeDocument.value!)}” to decide.`
            : 'are not stored. Open it to decide.'
      }`,
    )
  },
})

const documentServices: WorkspaceServices<ProjectContent> = {
  queue: saveQueue,
  preparation: savePreparation,
  autosaves: () => autosaveEnabled.value,
  pack,
  async write(content, owner) {
    try {
      await writeBound(content, owner)
    } catch (error) {
      console.warn('Inkspace could not store a project.', error)
      if (!owner.binding.open)
        notify(
          `The last changes to ${quotedTitle(content.title)} were not stored.`,
        )
      throw error
    }
  },
  storeCopy: saveProject,
  isNewerDatabase,
  measure: measureImage,
  async storeThumbnail(seen, preview) {
    const mark = projectNews.start()
    const entry = await storage.replaceThumbnail(seen, preview)
    if (entry) lastStored.value = { entry, mark }
  },
  report(error, document) {
    // The write itself reports what was lost with a closed document.
    if (!workspace.has(document)) return
    if (document === activeDocument.value) return notify(error)
    notify(
      `${quotedTitle(document.meta.title)} was not saved. ${(error as Error).message}`,
    )
  },
}

// For a document the engine has just shown.
export const createDocument = (
  editor: EngineDocument,
  stored: ProjectEntry | null,
  key = workspace.newKey(),
) => createWorkspaceDocument(key, editor, stored, documentServices)

export const versionCheck = createVersionCheck({
  read: storage.entry,
  writesEnded: saveQueue.flush,
  isWriting: saveQueue.isBusy,
  isHidden: () => document.hidden,
  // The tabs of the others show it.
  marked(document) {
    if (document === activeDocument.value)
      notify(
        `${quotedTitle(document.meta.title)} was ${document.binding.current ? 'changed' : 'deleted'} in another tab. Your work here is kept.`,
      )
  },
})
onChangeElsewhere((id) => {
  const open = workspace.byProject(id)
  if (open) versionCheck.check(open)
})

// Stores a project that is not open, under an id that was never used.
export function storeNewProject(content: ProjectContent) {
  return saveQueue.inTurn(content.id, () => saveProject(content, null))
}
// Packs a project that is not saved from an open document.
export const packInPlace = (data: DrawingDocument, preview?: string) =>
  savePreparation.run(() => pack(data, preview))

export function documentChanged(
  change: DocumentChange,
  editor: EngineDocument,
) {
  revision.value++
  workspace.byEditor(editor)?.changed(change)
}

// Changes the document that the open dialog is about, or else the shown one. Returns
// whether that worked, and reports a refusal.
export function changeDocument(change: (engine: DrawingEngine) => unknown) {
  try {
    const document = dialogDocument.value ?? activeDocument.value
    // The document of a dialog can be closed from another tab. The engine would then
    // change the one that is shown instead.
    if (!document || document !== activeDocument.value)
      throw new Error(CLOSED_MESSAGE)
    change(engine.value!)
    return true
  } catch (error) {
    notify(error)
    return false
  }
}

export function sessionChanged(
  change: SessionChange,
  editor: EngineDocument | null,
) {
  sessionChanges.value++
  if (change === 'integrity' && editor?.integrity === 'suspect')
    // Keeps the saved copy, and still warns when the user leaves the page.
    workspace.byEditor(editor)?.markDamaged()
}

watch(autosaveEnabled, (on) => {
  for (const document of workspace.documents.value)
    if (on) document.autosave()
    else document.stopAutosave()
})
let leavingPage = false
// The user has already decided to leave, so the browser need not ask again.
export function reloadPage() {
  leavingPage = true
  location.reload()
}
window.addEventListener('beforeunload', (event) => {
  const isSafe =
    workspace.documents.value.every(isSafeToClose) && !unfinishedWrites.value
  if (leavingPage || isSafe) return
  event.preventDefault()
  event.returnValue = true
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return versionCheck.pageShown()
  // Only an attempt: the browser may end the page before the saves are done.
  for (const open of workspace.documents.value) open.autosave()
})
