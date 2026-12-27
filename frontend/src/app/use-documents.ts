import { ref, shallowRef, type Ref } from 'vue'
import {
  blankDocument,
  withoutCloudLink,
  type DrawingDocument,
  type NewCanvasRequest,
} from '../editor/document/drawing-document'
import { shownTitle } from '../features/library/project-title'
import type { useLibrary } from '../features/library/use-library'
import { readProject, type Concern } from '../persistence/project-reader'
import type { ProjectEntry } from '../persistence/project-storage'
import { services, type Item } from '../services'
import { ENGINE_MISSING_MESSAGE, openInEditor } from '../session/open-document'
import type { Current, OpenRequest } from '../session/open-requests'
import {
  activeDialog,
  binding,
  bindOpenDocument,
  busy,
  cloudStatus,
  documentChanged,
  documentMeta,
  engine,
  notify,
  openRequests,
  repairThumbnail,
  save,
  saveAsCopy,
} from '../session/studio-session'
import { autosaveEnabled } from '../shared/preferences'
import {
  copyQuestion,
  openStoredProject,
  ProjectMissingError,
  readStoredProject,
} from './stored-projects'
import { leaveOpenDocument } from './use-leaving'

// Storage that takes longer to open a project is shown as slow, with a way out.
const SLOW_OPEN_MS = 4000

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

// Imports and copies never replace the project they come from.
function asNewProject(document: DrawingDocument): DrawingDocument {
  return { ...withoutCloudLink(document), id: crypto.randomUUID() }
}

// Every way to open a document in the studio, and the tabs of open documents.
export function useDocuments(
  page: Ref<Page>,
  studio: () => Studio | undefined,
  library: Pick<ReturnType<typeof useLibrary>, 'applyDeletion'>,
) {
  const tabs = ref<DocumentTab[]>([])
  // The request that waits for slow storage.
  const slowOpen = shallowRef<OpenRequest | null>(null)

  function removeTab(id: string) {
    tabs.value = tabs.value.filter((tab) => tab.id !== id)
  }
  function renameTab(id: string | undefined, title: string) {
    const tab = tabs.value.find((tab) => tab.id === id)
    if (tab) tab.title = title
  }

  // The document on screen keeps its tab and name when its stored project changes. Its
  // next save is refused, and its work can still be kept.
  const isOnScreen = (id: string) =>
    !!binding.value?.open && binding.value.projectId === id

  // Stores the open document as a new project, and continues in that one.
  async function continueAsCopy() {
    const { id } = documentMeta.value!
    const outcome = await saveAsCopy()
    if (outcome === 'copied') {
      const meta = documentMeta.value!
      const tab = tabs.value.find((tab) => tab.id === id)
      if (tab) Object.assign(tab, { id: meta.id, title: meta.title })
      cloudStatus.value = 'Local only'
    }
    return outcome
  }

  async function showOpened(stored: ProjectEntry | null) {
    const meta = engine.value!.meta()!
    documentMeta.value = meta
    bindOpenDocument(stored)
    if (tabs.value.some((tab) => tab.id === meta.id))
      renameTab(meta.id, meta.title)
    else tabs.value.push({ id: meta.id, title: meta.title })
    page.value = 'Studio'
    activeDialog.value = ''
    slowOpen.value = null
    cloudStatus.value = 'Local only'
    if (!stored) {
      documentChanged()
      if (autosaveEnabled.value) void save().catch(notify)
    }
    // Before anything is awaited, so it knows the document as it was opened.
    if (stored) void repairThumbnail(stored)
    await studio()?.fit()
  }

  // `stored` is the project this browser already has exactly as it is opened.
  function open(
    data: DrawingDocument,
    stored: ProjectEntry | null,
    current: Current,
    options: { growth?: boolean; discardCurrent?: boolean } = {},
  ) {
    studio()?.finish()
    return openInEditor(
      {
        engine: engine.value,
        saveCurrent: async () =>
          options.discardCurrent || leaveOpenDocument(current),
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
      await open(blankDocument(settings), null, current, { growth: true })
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
      await open(copy, null, current, { growth: true })
    })
  }

  // Can be cancelled when storage is slow to answer.
  async function openStored(
    item: Pick<Item, 'id' | 'revision' | 'title'>,
    options: { discardCurrent?: boolean } = {},
  ) {
    const request = openRequests.start(async (current) => {
      studio()?.finish()
      const slow = setTimeout(() => (slowOpen.value = request), SLOW_OPEN_MS)
      const { document, entry, concerns } = await readStoredProject(item)
        .then((stored) => openStoredProject(stored, current))
        .finally(() => {
          clearTimeout(slow)
          if (slowOpen.value === request) slowOpen.value = null
        })
      if (!current()) return
      if (!concerns.length) return open(document, entry, current, options)
      if (!confirm(copyQuestion(concerns))) return
      await open(asNewProject(document), null, current, options)
    })
    const outcome = await request.done
    if (outcome.kind !== 'failed') return
    if (outcome.error instanceof ProjectMissingError) {
      library.applyDeletion(item.id)
      if (!isOnScreen(item.id)) removeTab(item.id)
      notify(`“${shownTitle(item.title)}” is no longer in this browser.`)
    } else notify(outcome.error)
  }
  function cancelSlowOpen() {
    slowOpen.value?.cancel()
    slowOpen.value = null
  }

  function openItem(item: Item) {
    if (item.source === 'Local') return openStored(item)
    return openRequests.run(async (current) => {
      const data = await services.projects.open(item)
      if (current()) await open(data, null, current)
    })
  }

  // Replaces the open document by the stored project, giving up its changes.
  function openOtherVersion() {
    return openStored(binding.value!.current!, { discardCurrent: true })
  }

  // The caller shows the questions and failures of this request and can cancel it.
  function openFile(
    file: File,
    acceptCopy: (concerns: Concern[]) => Promise<boolean>,
  ): OpenRequest {
    return openRequests.start(async (current) => {
      const { document, concerns } = await readProject(file, current)
      if (concerns.length && !(await acceptCopy(concerns))) return
      if (current()) await open(asNewProject(document), null, current)
    })
  }

  function switchTo(id: string) {
    if (id === documentMeta.value?.id && page.value === 'Studio') {
      // Choosing the open document while another one is loading cancels that load.
      if (busy.value) void openRequests.run(async () => {})
      return
    }
    const tab = tabs.value.find((tab) => tab.id === id)
    return openStored({ id, revision: '', title: tab?.title ?? '' })
  }

  // The tab stays when its document could not be left, for example because saving
  // failed.
  async function closeTab(id: string, leaveStudio: () => Promise<void>) {
    if (busy.value) return
    // Its id changes when the user keeps the work as a copy while leaving.
    const closing = tabs.value.find((tab) => tab.id === id)
    if (!closing) return
    if (id === documentMeta.value?.id) {
      const other = tabs.value.find((tab) => tab.id !== id)
      if (other) {
        await switchTo(other.id)
        if (documentMeta.value?.id === closing.id) return
      } else {
        await leaveStudio()
        if (page.value === 'Studio') return
      }
    }
    removeTab(closing.id)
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
    isOnScreen,
    slowOpen,
    cancelSlowOpen,
    continueAsCopy,
    create,
    startDrawing,
    openResizedCopy,
    openItem,
    openOtherVersion,
    openFile,
    switchTo,
    closeTab,
    removeTab,
    renameTab,
    renameOpenDocument,
  }
}
