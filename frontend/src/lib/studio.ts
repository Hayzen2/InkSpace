import { ref, shallowRef, watch } from 'vue'
import { DrawingEngine } from '../editor/engine'
import { type DrawingDocument } from '../editor/model'
import { storage, packForStorage } from './projects'
import { auto } from './preferences'

export const engine = shallowRef<DrawingEngine>()
export const doc = shallowRef<DrawingDocument>()
export const revision = ref(0),
  dirty = ref(false),
  status = ref('Unsaved'),
  cloudStatus = ref('Local only')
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
export function snapshot() {
  const { title, id, cloudId } = doc.value!
  return engine.value!.serialize({ title, id, cloudId })
}
let writing = Promise.resolve()
let savingRevision = -1
export async function save() {
  clearTimeout(timer)
  if (!dirty.value || savingRevision === revision.value) return writing
  const current = revision.value
  savingRevision = current
  status.value = 'Saving…'
  try {
    const data = snapshot(),
      preview = engine.value!.preview()
    writing = writing
      .catch(() => {})
      .then(async () => storage.save(data, await packForStorage(data), preview))
    await writing
    if (current === revision.value) {
      dirty.value = false
      status.value = 'Saved locally'
    }
  } catch (e) {
    if (current === revision.value) status.value = 'Save failed'
    throw e
  } finally {
    if (current === savingRevision) savingRevision = -1
  }
}
export function changed() {
  revision.value++
  dirty.value = true
  status.value = 'Unsaved'
  clearTimeout(timer)
  if (auto.value) timer = window.setTimeout(() => save().catch(tell), 1200)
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
