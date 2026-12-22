import { ref, shallowRef, watch } from 'vue'
import type {
  DrawingEngine,
  SessionChange,
} from '../editor/engine/drawing-engine'
import type { DocumentMeta } from '../editor/document/document-state'
import { storage, packForStorage } from '../persistence/project-storage'
import { auto } from '../shared/preferences'
import { saveQueue } from './save-queue'
import { AUTOSAVE_PAUSED, createAutosaver } from './autosave'
import { createOpenRequests } from './open-requests'

export const engine = shallowRef<DrawingEngine>()
// Metadata of the open document, published by the engine. Pixels and layer
// images never live in Vue state.
export const doc = shallowRef<DocumentMeta>()
// `revision` counts document changes (they need saving); `session` counts
// editing-session changes such as the active layer or undo availability.
export const revision = ref(0),
  session = ref(0),
  dirty = ref(false),
  status = ref('Unsaved'),
  cloudStatus = ref('Local only')
// Counts changes in canvas memory. Only the New canvas dialog may read it: a
// panel that did would create previews, which change memory again.
export const memoryChanges = ref(0)
export const notice = ref(''),
  modal = ref(''),
  busy = ref(false)
let timeout: number, timer: number
export function tell(msg: unknown) {
  notice.value = msg instanceof Error ? msg.message : String(msg)
  clearTimeout(timeout)
  timeout = window.setTimeout(() => (notice.value = ''), 4500)
}
export async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  try {
    await action()
  } catch (e) {
    tell(e)
  } finally {
    busy.value = false
  }
}
export const openRequests = createOpenRequests({
  engine: () => engine.value,
  busy: () => busy.value,
  setBusy: (on) => (busy.value = on),
  report: tell,
})
export function snapshot() {
  return engine.value!.serialize()
}
const autosaver = createAutosaver({
  engine: () => engine.value,
  queue: saveQueue,
  write: async (data, preview) =>
    storage.save(data, await packForStorage(data), preview),
  status: {
    revision: () => revision.value,
    dirty: () => dirty.value,
    markSaved: () => (dirty.value = false),
    setStatus: (text) => (status.value = text),
  },
})
export function save() {
  clearTimeout(timer)
  return autosaver.save()
}
// Called when another document session starts, so a timer set for the
// previous document cannot fire for the new one.
export function cancelAutosave() {
  clearTimeout(timer)
}
export function documentChanged() {
  revision.value++
  dirty.value = true
  status.value = 'Unsaved'
  clearTimeout(timer)
  if (!auto.value) return
  const due = engine.value?.session()
  timer = window.setTimeout(() => autosaver.save(due).catch(tell), 1200)
}
export function sessionChanged(change?: SessionChange) {
  session.value++
  if (change === 'integrity' && engine.value?.integrity() === 'suspect') {
    // What is on screen differs from the saved copy, which must stay as it
    // is, so nothing is saved and leaving the page still warns.
    clearTimeout(timer)
    dirty.value = true
    status.value = AUTOSAVE_PAUSED
  }
}
watch(auto, (on) => {
  if (!on) clearTimeout(timer)
  else if (dirty.value) save().catch(tell)
})
window.addEventListener('beforeunload', (e) => {
  if (dirty.value) {
    e.preventDefault()
    e.returnValue = true
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && dirty.value && auto.value) save().catch(tell)
})
