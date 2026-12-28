import { shallowRef, type Ref } from 'vue'
import {
  blankDocument,
  withoutCloudLink,
  type DrawingDocument,
  type NewCanvasRequest,
} from '../../editor/document/drawing-document'
import {
  CLOSED_MESSAGE,
  type EngineDocument,
} from '../../editor/engine/engine-document'
import type { useLibrary } from '../../features/library/composables/use-library'
import {
  readProject,
  type Concern,
} from '../../persistence/project-files/project-reader'
import type { ProjectEntry } from '../../persistence/storage/project-storage'
import { services, type Item } from '../../services'
import { noteOwner, sameContent } from '../../session/documents/document-owner'
import { explainRefusal } from '../../session/memory/memory-refusal'
import {
  ENGINE_MISSING_MESSAGE,
  openInEditor,
} from '../../session/documents/open-document'
import type {
  Current,
  OpenRequest,
} from '../../session/documents/open-requests'
import {
  activeDialog,
  activeDocument,
  createDocument,
  engine,
  memory,
  notify,
  openRequests,
  versionCheck,
  workspace,
} from '../../session/studio-session'
import {
  bytesOf,
  type WorkspaceDocument,
} from '../../session/documents/workspace-document'
import { shownTitle } from '../../shared/shown-title'
import {
  copyQuestion,
  openStoredProject,
  ProjectMissingError,
  readStoredProject,
} from '../stored-projects'

// Storage that takes longer to open a project is shown as slow, with a way out.
const SLOW_OPEN_MS = 4000

export type Page = 'Home' | 'Library' | 'Studio'
interface Studio {
  // Ends a stroke that is still being drawn, and lets go of the pointers.
  finish(): void
}

// Imports and copies never replace the project they come from.
function asNewProject(document: DrawingDocument): DrawingDocument {
  return { ...withoutCloudLink(document), id: crypto.randomUUID() }
}

// Saving encodes changed layers, which would hold up the picture of the document that
// was just chosen. A hidden page paints nothing, and saves by itself.
export function saveAfterPaint(document: WorkspaceDocument | null) {
  if (document) requestAnimationFrame(() => setTimeout(document.autosave))
}

// Every way to open a document in the studio, and to go from one to another.
export function useDocuments(
  page: Ref<Page>,
  studio: () => Studio | undefined,
  library: Pick<ReturnType<typeof useLibrary>, 'applyDeletion'>,
) {
  // The request that waits for slow storage.
  const slowOpen = shallowRef<OpenRequest | null>(null)
  let newerVersion: OpenRequest | null = null

  function showStudio() {
    page.value = 'Studio'
    activeDialog.value = ''
    slowOpen.value = null
  }

  // Runs in the step in which the engine shows the new document.
  function addOpened(
    editor: EngineDocument,
    stored: ProjectEntry | null,
    replaced?: WorkspaceDocument,
  ) {
    const previous = activeDocument.value
    const same = workspace.byProject(editor.meta().id)
    if (same && same !== replaced) {
      // A copy took this project meanwhile, and a project is open only once.
      engine.value!.close(editor, same.editor)
      workspace.activate(same)
    } else {
      const opened = createDocument(editor, stored, replaced?.key)
      if (replaced) workspace.replace(replaced, opened)
      else workspace.add(opened)
      if (stored) void opened.repairThumbnail(stored)
      else opened.autosave()
    }
    showStudio()
    if (previous !== replaced) saveAfterPaint(previous)
  }

  // `stored` is the project this browser already has exactly as it is opened.
  async function open(
    data: DrawingDocument,
    stored: ProjectEntry | null,
    current: Current,
    options: {
      growth?: boolean
      replaced?: WorkspaceDocument
      // The open document it was made of.
      source?: WorkspaceDocument
      mayShow?: () => void
    } = {},
  ) {
    const { growth, replaced, source, mayShow } = options
    studio()?.finish()
    await fitting(
      data.title,
      () =>
        openInEditor(
          {
            engine: engine.value,
            hasOthers: () => othersThan(replaced) > 0,
            confirm: (question) => confirm(question),
            mayShow,
            commit: (editor) => addOpened(editor, stored, replaced),
          },
          data,
          current,
          { growth, replaces: !!replaced },
        ),
      { growth, needed: replaced ?? source },
    )
  }

  const othersThan = (replaced?: WorkspaceDocument) =>
    workspace.documents.value.filter((document) => document !== replaced).length
  // Says that closing documents helps, if something does not fit beside them.
  async function fitting<T>(
    title: string,
    work: () => T | Promise<T>,
    // `needed` cannot be closed to make room.
    { growth, needed }: { growth?: boolean; needed?: WorkspaceDocument },
  ): Promise<T> {
    try {
      return await work()
    } catch (error) {
      const documents = {
        open: workspace.documents.value.length,
        closable: othersThan(needed),
        kept: growth ? (needed ? bytesOf(needed) : 0) : undefined,
      }
      throw explainRefusal(error, documents, title)
    }
  }

  // Null when a newer request took over while waiting.
  async function readyEngine(current: Current) {
    const ready = engine.value
    if (!ready) throw new Error(ENGINE_MISSING_MESSAGE)
    studio()?.finish()
    await ready.whenIdle()
    return current() ? ready : null
  }

  // Shows a document that is already open. Nothing is read, decoded or saved first.
  async function activate(document: WorkspaceDocument) {
    if (document === activeDocument.value && page.value === 'Studio') {
      // Choosing the open document while another one is loading cancels that load.
      openRequests.replace()
      activeDialog.value = ''
      return
    }
    await openRequests.run(
      async (current) => {
        if (!(await readyEngine(current)) || !workspace.has(document)) return
        const previous = activeDocument.value
        if (document !== previous) {
          workspace.activate(document)
          saveAfterPaint(previous)
        }
        current.committed()
        showStudio()
        versionCheck.check(document)
      },
      { switching: true },
    )
  }

  // The caller gets the request, so it can cancel exactly this creation and show
  // its failure in the right place.
  function create(settings: NewCanvasRequest): OpenRequest {
    return openRequests.start(async (current) => {
      const ready = await readyEngine(current)
      if (!ready) return
      // Refuse before the document is built.
      const { width, height, title } = settings
      await fitting(
        title,
        () =>
          ready.checkCapacity({
            kind: 'new',
            next: { width, height, layers: 1 },
          }),
        { growth: true },
      )
      if (!current()) return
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

  function openResizedCopy(
    document: WorkspaceDocument,
    title: string,
    width: number,
    height: number,
  ) {
    void openRequests.run(async (current) => {
      const ready = await readyEngine(current)
      if (!ready) return
      if (!workspace.has(document)) throw new Error(CLOSED_MESSAGE)
      const { editor, meta } = document
      // Refuse before the current layers are encoded.
      const layers = editor.content.layers.length
      await fitting(
        title,
        () =>
          ready.checkCapacity({
            kind: 'resize',
            current: { width: meta.width, height: meta.height, layers },
            next: { width, height, layers },
          }),
        { growth: true, needed: document },
      )
      if (!current()) return
      const copy = {
        ...editor.serialize(),
        id: crypto.randomUUID(),
        cloudId: undefined,
        title,
        width,
        height,
      }
      await open(copy, null, current, { growth: true, source: document })
    })
  }

  // Reads a stored project. Can be cancelled when storage is slow to answer.
  async function openStored(
    item: Pick<Item, 'id' | 'revision' | 'title'>,
    show: (
      stored: Awaited<ReturnType<typeof openStoredProject>>,
      current: Current,
    ) => Promise<void> | void,
    started?: (request: OpenRequest) => void,
  ) {
    const request = openRequests.start(async (current) => {
      studio()?.finish()
      const read = readStoredProject(item).then((stored) =>
        memory.whileHolding('opening', stored.file.size, () =>
          openStoredProject(stored, current),
        ),
      )
      const stored = await read.finally(endWaiting)
      if (current()) await show(stored, current)
    })
    const slow = setTimeout(() => (slowOpen.value = request), SLOW_OPEN_MS)
    function endWaiting() {
      clearTimeout(slow)
      if (slowOpen.value === request) slowOpen.value = null
    }
    void request.left.then(endWaiting)
    started?.(request)
    const outcome = await request.done
    if (outcome.kind !== 'failed') return
    if (outcome.error instanceof ProjectMissingError) {
      library.applyDeletion(item.id)
      notify(`“${shownTitle(item.title)}” is no longer in this browser.`)
    } else notify(outcome.error)
  }
  function cancelSlowOpen() {
    slowOpen.value?.cancel()
    slowOpen.value = null
  }

  async function openAsCopy(
    document: DrawingDocument,
    concerns: Concern[],
    current: Current,
  ) {
    if (confirm(copyQuestion(concerns)))
      await open(asNewProject(document), null, current)
  }

  function openItem(item: Item) {
    if (item.source !== 'Local')
      return openRequests.run(async (current) => {
        const data = await services.projects.open(item)
        if (current()) await open(data, null, current)
      })
    // Its unsaved work and undo steps are in memory, not in the library.
    const document = workspace.byProject(item.id)
    if (document) return activate(document)
    return openStored(item, ({ document, entry, concerns }, current) =>
      concerns.length
        ? openAsCopy(document, concerns, current)
        : open(document, entry, current),
    )
  }

  // Replaces a document by what another tab stored, after the user agreed to lose
  // what is here. Until the newer version is ready, nothing is lost.
  async function openNewerVersion(replaced: WorkspaceDocument) {
    const newer = replaced.binding.current
    if (!newer) return
    const lost = replaced.dirty
      ? 'Your unsaved changes and undo steps here will be lost.'
      : 'Your undo steps here will be lost.'
    const title = shownTitle(replaced.meta.title)
    if (!confirm(`Open the newer version of “${title}”? ${lost}`)) return
    const agreed = noteOwner(replaced)
    function mayShow() {
      if (!sameContent(agreed))
        throw new Error(
          'The document here was changed meanwhile, so it was kept.',
        )
    }
    await openStored(
      newer,
      async ({ document, entry, concerns }, current) => {
        if (concerns.length) return openAsCopy(document, concerns, current)
        await engine.value?.whenIdle()
        if (!current()) return
        mayShow()
        await open(document, entry, current, { replaced, mayShow })
      },
      (request) => (newerVersion = request),
    )
  }
  // The user keeps the document here after all.
  function cancelNewerVersion() {
    newerVersion?.cancel()
    newerVersion = null
  }

  // The caller shows the questions and failures of this request and can cancel it.
  function openFile(
    file: File,
    acceptCopy: (concerns: Concern[]) => Promise<boolean>,
  ): OpenRequest {
    return openRequests.start((current) =>
      memory.whileHolding('opening', file.size, async () => {
        const { document, concerns } = await readProject(file, current)
        if (concerns.length && !(await acceptCopy(concerns))) return
        if (current()) await open(asNewProject(document), null, current)
      }),
    )
  }

  function renameDocument(document: WorkspaceDocument, title: string) {
    // The engine reports the change, which also starts the autosave timer.
    if (title) document.editor.updateMeta({ title })
  }

  return {
    slowOpen,
    cancelSlowOpen,
    activate,
    create,
    startDrawing,
    openResizedCopy,
    openItem,
    openNewerVersion,
    cancelNewerVersion,
    openFile,
    renameDocument,
  }
}
