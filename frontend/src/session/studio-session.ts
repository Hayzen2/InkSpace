import { ref, shallowRef, watch } from 'vue'
import type {
  DrawingEngine,
  SessionChange,
} from '../editor/engine/drawing-engine'
import type { DocumentMeta } from '../editor/document/document-state'
import { packForStorage } from '../persistence/project-archive'
import { storage } from '../persistence/project-storage'
import { autosaveEnabled } from '../shared/preferences'
import { AUTOSAVE_PAUSED, createAutosaver } from './autosave'
import { createOpenRequests } from './open-requests'
import { saveQueue } from './save-queue'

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
export const saveStatus = ref('Unsaved')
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

const autosaver = createAutosaver({
  engine: () => engine.value,
  queue: saveQueue,
  write: async (data, preview) =>
    storage.save(data, await packForStorage(data), preview),
  status: {
    revision: () => revision.value,
    dirty: () => dirty.value,
    markSaved: () => (dirty.value = false),
    setStatus: (text) => (saveStatus.value = text),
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
  saveStatus.value = 'Unsaved'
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
    saveStatus.value = AUTOSAVE_PAUSED
  }
}

watch(autosaveEnabled, (on) => {
  if (!on) cancelAutosave()
  else if (dirty.value) save().catch(notify)
})
window.addEventListener('beforeunload', (event) => {
  if (!dirty.value) return
  event.preventDefault()
  event.returnValue = true
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && dirty.value && autosaveEnabled.value)
    save().catch(notify)
})
