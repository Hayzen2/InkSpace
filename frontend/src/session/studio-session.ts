import { computed, ref, shallowReactive, shallowRef, watch } from 'vue'
import type {
  DrawingEngine,
  SessionChange,
} from '../editor/engine/drawing-engine'
import type { DocumentMeta } from '../editor/document/document-state'
import { isNewerDatabase } from '../persistence/project-database'
import {
  packForStorage,
  storage,
  type ChangeResult,
  type ProjectContent,
  type ProjectEntry,
} from '../persistence/project-storage'
import { autosaveEnabled } from '../shared/preferences'
import { AUTOSAVE_PAUSED, createAutosaver } from './autosave'
import {
  bindDocument,
  createBoundWriter,
  type DocumentBinding,
} from './document-binding'
import { createOpenRequests } from './open-requests'
import { projectNews } from './project-news'
import { createCopier } from './save-as-copy'
import { saveQueue } from './save-queue'
import { createThumbnailRepair, measureImage } from './thumbnail-repair'

const NOTICE_MS = 4500
const AUTOSAVE_DELAY_MS = 1200

export const engine = shallowRef<DrawingEngine>()
// Only metadata: pixels and layer images never live in Vue state.
export const documentMeta = shallowRef<DocumentMeta>()
// Counts document changes, which need saving.
export const revision = ref(0)
// Counts other editor changes, such as the active layer or undo availability.
export const sessionChanges = ref(0)
// Counts changes in canvas memory. Only the New canvas dialog may read it: a
// panel that did would create previews, which change memory again.
export const memoryChanges = ref(0)

export const dirty = ref(false)
// The stored project of the open document.
export const binding = shallowRef<DocumentBinding>()
// Whether a brush failure may have left wrong pixels on a layer.
export const mayBeDamaged = computed(() => {
  void sessionChanges.value
  return engine.value?.integrity() === 'suspect'
})
const saveProgress = ref('Unsaved')
// A lasting problem hides the progress of single saves. Damage comes first, because
// it also rules out saving a copy.
export const saveStatus = computed(() =>
  mayBeDamaged.value
    ? AUTOSAVE_PAUSED
    : binding.value?.refused
      ? 'Changed in another tab'
      : binding.value?.unanswered
        ? 'Storage is not responding'
        : saveProgress.value,
)
// Writes without an answer, including those of documents that were left.
export const unfinishedWrites = ref(0)
// The latest project this tab stored, for the library. The mark tells when it was
// requested (see project-news).
export const lastStored = shallowRef<{ entry: ProjectEntry; mark: number }>()
export const cloudStatus = ref('Local only')
export const notice = ref('')
// The title of the open dialog, or an empty string.
export const activeDialog = ref('')
export const busy = ref(false)

let noticeTimer: number
export function notify(message: unknown) {
  notice.value = message instanceof Error ? message.message : String(message)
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

// Counts a write until storage answers, and tells the library about it.
async function saveProject(
  ...args: Parameters<typeof storage.save>
): ReturnType<typeof storage.save> {
  unfinishedWrites.value++
  const mark = projectNews.start()
  try {
    const result = await storage.save(...args)
    if (result.kind === 'stored')
      lastStored.value = { entry: result.entry, mark }
    return result
  } finally {
    unfinishedWrites.value--
  }
}

const writeBound = createBoundWriter<ProjectContent>({
  save: saveProject,
  refused: ({ open, current }) =>
    notify(
      `This project was ${current ? 'changed' : 'deleted'} in another tab, so your last changes ${
        open
          ? 'are not stored. Select “Changed in another tab” to decide.'
          : 'to it were not stored.'
      }`,
    ),
})

const autosaver = createAutosaver({
  engine: () => engine.value,
  binding: () => binding.value,
  queue: saveQueue,
  async write(data, preview, bound) {
    try {
      await writeBound(await packForStorage(data, preview), bound!)
    } catch (error) {
      console.warn('Inkspace could not store a project.', error)
      if (!bound!.open)
        notify('The last changes to a project you left were not stored.')
      throw error
    }
  },
  status: {
    revision: () => revision.value,
    dirty: () => dirty.value,
    markSaved: () => (dirty.value = false),
    setStatus: (text) => (saveProgress.value = text),
  },
  report: notify,
})

// Connects the document the engine just opened to its stored project, or to none.
export function bindOpenDocument(stored: ProjectEntry | null) {
  releaseDocument()
  const { id } = engine.value!.meta()!
  binding.value = shallowReactive(
    bindDocument(id, engine.value!.session(), stored),
  )
  dirty.value = !stored
  saveProgress.value = stored ? 'Saved locally' : 'Unsaved'
}

// The document was left: it starts no more saves, and its results no longer show.
export function releaseDocument() {
  cancelAutosave()
  if (binding.value) binding.value.open = false
  dirty.value = false
}

// Stores a project that is not open, under an id that was never used.
export async function storeNewProject(content: ProjectContent) {
  let result!: ChangeResult
  await saveQueue.enqueue({
    id: content.id,
    seq: saveQueue.nextSeq(),
    async write() {
      result = await saveProject(content, null)
    },
  })
  return result
}

export const saveAsCopy = createCopier({
  engine: () => engine.value,
  binding: () => binding.value,
  queue: saveQueue,
  revision: () => revision.value,
  save: async (data, preview, seen) =>
    saveProject(await packForStorage(data, preview), seen),
  adopted(entry, current) {
    bindOpenDocument(entry)
    documentMeta.value = engine.value!.meta()
    if (!current) documentChanged()
  },
})

// Looks at the library picture of a project that was just opened.
export const repairThumbnail = createThumbnailRepair({
  engine: () => engine.value,
  binding: () => binding.value,
  revision: () => revision.value,
  isNewerDatabase,
  measure: measureImage,
  async store(seen, preview) {
    const mark = projectNews.start()
    const entry = await storage.replaceThumbnail(seen, preview)
    if (entry) lastStored.value = { entry, mark }
  },
})

let autosaveTimer: number
export function save() {
  cancelAutosave()
  return autosaver.save()
}
// Called when another document opens, so the timer of the previous one cannot
// fire for it.
export function cancelAutosave() {
  clearTimeout(autosaveTimer)
}

export function documentChanged() {
  revision.value++
  dirty.value = true
  saveProgress.value = 'Unsaved'
  cancelAutosave()
  if (!autosaveEnabled.value) return
  const session = engine.value?.session()
  autosaveTimer = window.setTimeout(
    () => autosaver.save(session).catch(notify),
    AUTOSAVE_DELAY_MS,
  )
}

export function sessionChanged(change?: SessionChange) {
  sessionChanges.value++
  if (change === 'integrity' && engine.value?.integrity() === 'suspect') {
    // The screen may show a damaged layer. Keep the saved copy, and still warn
    // when the user leaves the page.
    cancelAutosave()
    dirty.value = true
  }
}

watch(autosaveEnabled, (on) => {
  if (!on) cancelAutosave()
  else if (dirty.value) save().catch(notify)
})
let leavingPage = false
// The user has already decided to leave, so the browser need not ask again.
export function reloadPage() {
  leavingPage = true
  location.reload()
}
window.addEventListener('beforeunload', (event) => {
  if (leavingPage || (!dirty.value && !unfinishedWrites.value)) return
  event.preventDefault()
  event.returnValue = true
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && dirty.value && autosaveEnabled.value)
    save().catch(notify)
})
