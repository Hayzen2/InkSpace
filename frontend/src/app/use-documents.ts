import { ref, type Ref } from 'vue'
import {
  blankDocument,
  type DrawingDocument,
  type NewCanvasRequest,
} from '../editor/document/drawing-document'
import { unpackDocument } from '../persistence/project-archive'
import { storage } from '../persistence/project-storage'
import { services, type Item } from '../services'
import { ENGINE_MISSING_MESSAGE, openInEditor } from '../session/open-document'
import type { Current, OpenRequest } from '../session/open-requests'
import { saveQueue } from '../session/save-queue'
import {
  activeDialog,
  busy,
  cancelAutosave,
  cloudStatus,
  dirty,
  documentChanged,
  documentMeta,
  engine,
  notify,
  openRequests,
  save,
  saveStatus,
} from '../session/studio-session'
import { autosaveEnabled } from '../shared/preferences'

export type Page = 'Home' | 'Library' | 'Studio'
export interface DocumentTab {
  id: string
  title: string
}
interface Studio {
  // Ends a stroke that is still being drawn.
  finish(): void
  fit(): Promise<void>
}

// Every way to open a document in the studio, and the tabs of open documents.
export function useDocuments(
  page: Ref<Page>,
  studio: () => Studio | undefined,
) {
  const tabs = ref<DocumentTab[]>([])

  function removeTab(id: string) {
    tabs.value = tabs.value.filter((tab) => tab.id !== id)
  }
  function renameTab(id: string | undefined, title: string) {
    const tab = tabs.value.find((tab) => tab.id === id)
    if (tab) tab.title = title
  }

  async function showOpened(stored: boolean) {
    const meta = engine.value!.meta()!
    documentMeta.value = meta
    cancelAutosave()
    if (!tabs.value.some((tab) => tab.id === meta.id))
      tabs.value.push({ id: meta.id, title: meta.title })
    page.value = 'Studio'
    activeDialog.value = ''
    cloudStatus.value = 'Local only'
    if (stored) {
      dirty.value = false
      saveStatus.value = 'Saved locally'
    } else {
      documentChanged()
      if (autosaveEnabled.value) void save().catch(notify)
    }
    await studio()?.fit()
  }

  // `stored` tells whether this browser already has the document as it is.
  function open(
    data: DrawingDocument,
    stored: boolean,
    current: Current,
    options: { growth?: boolean } = {},
  ) {
    studio()?.finish()
    return openInEditor(
      {
        engine: engine.value,
        saveCurrent: () => save(),
        confirm: (question) => confirm(question),
        commit: () => showOpened(stored),
      },
      data,
      current,
      options,
    )
  }

  // Null when a newer request took over while waiting.
  async function readyEngine(current: Current) {
    const ready = engine.value
    if (!ready) throw new Error(ENGINE_MISSING_MESSAGE)
    studio()?.finish()
    await ready.whenIdle()
    return current() ? ready : null
  }

  // The caller gets the request, so it can cancel exactly this creation and show
  // its failure in the right place.
  function create(settings: NewCanvasRequest): OpenRequest {
    return openRequests.start(async (current) => {
      const ready = await readyEngine(current)
      if (!ready) return
      // Refuse before the document is built.
      const { width, height } = settings
      ready.checkCapacity({ kind: 'new', next: { width, height, layers: 1 } })
      await open(blankDocument(settings), false, current, { growth: true })
    })
  }

  async function startDrawing() {
    const outcome = await create({
      title: 'Untitled illustration',
      width: 1280,
      height: 800,
      dpi: 96,
      background: '#ffffff',
    }).done
    if (outcome.kind === 'failed') notify(outcome.error)
  }

  function openResizedCopy(title: string, width: number, height: number) {
    void openRequests.run(async (current) => {
      const ready = await readyEngine(current)
      if (!ready) return
      // Refuse before the current layers are encoded.
      const layers = ready.list().length
      ready.checkCapacity({
        kind: 'resize',
        current: { width: ready.width, height: ready.height, layers },
        next: { width, height, layers },
      })
      const copy = {
        ...ready.serialize(),
        id: crypto.randomUUID(),
        cloudId: undefined,
        title,
        width,
        height,
      }
      await open(copy, false, current, { growth: true })
    })
  }

  function openItem(item: Item) {
    const isLocal = item.source === 'Local'
    return openRequests.run(async (current) => {
      // A save of this project may still be on its way to storage.
      if (isLocal) await saveQueue.flush(item.id)
      if (!current()) return
      const data = await services.projects.open(item)
      if (!current()) return
      await open(data, isLocal, current)
    })
  }

  function openFile(file: File) {
    void openRequests.run(async (current) => {
      const data = await unpackDocument(file)
      if (!current()) return
      data.id = crypto.randomUUID()
      delete data.cloudId
      await open(data, false, current)
    })
  }

  function switchTo(id: string) {
    if (id === documentMeta.value?.id && page.value === 'Studio') {
      // Choosing the open document while another one is loading cancels that load.
      if (busy.value) void openRequests.run(async () => {})
      return
    }
    return openRequests.run(async (current) => {
      studio()?.finish()
      await saveQueue.flush(id)
      if (!current()) return
      const project = (await storage.list()).find((p) => p.id === id)
      if (!current()) return
      if (!project) throw Error('Local project no longer available')
      const data = await unpackDocument(project.file)
      if (!current()) return
      await open(data, true, current)
    })
  }

  // The tab stays when its document could not be left, for example because saving
  // failed.
  async function closeTab(id: string, leaveStudio: () => Promise<void>) {
    if (busy.value) return
    if (id === documentMeta.value?.id) {
      const other = tabs.value.find((tab) => tab.id !== id)
      if (other) {
        await switchTo(other.id)
        if (documentMeta.value?.id === id) return
      } else {
        await leaveStudio()
        if (page.value === 'Studio') return
      }
    }
    removeTab(id)
  }

  function renameOpenDocument(title: string) {
    if (!title || !engine.value) return
    // The engine reports the change, which also starts the autosave timer.
    engine.value.updateMeta({ title })
    documentMeta.value = engine.value.meta()
    renameTab(documentMeta.value?.id, title)
  }

  return {
    tabs,
    create,
    startDrawing,
    openResizedCopy,
    openItem,
    openFile,
    switchTo,
    closeTab,
    removeTab,
    renameTab,
    renameOpenDocument,
  }
}
