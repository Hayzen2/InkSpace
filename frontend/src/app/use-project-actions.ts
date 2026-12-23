import type { Ref } from 'vue'
import { withoutCloudLink } from '../editor/document/drawing-document'
import { moveEarlierProject } from '../persistence/earlier-projects'
import { packProject } from '../persistence/project-archive'
import { projectFilename } from '../persistence/project-filename'
import {
  storage,
  type ChangeResult,
  type ProjectEntry,
  type Seen,
} from '../persistence/project-storage'
import { services, type Item } from '../services'
import { saveQueue } from '../session/save-queue'
import { answerInTime, NOTHING_DONE } from '../session/storage-answer'
import {
  activeDialog,
  lastStored,
  notify,
  runExclusive,
  storeNewProject,
} from '../session/studio-session'
import { download } from '../shared/download'
import {
  openStoredProject,
  readStoredFile,
  readStoredProject,
} from './stored-projects'
import type { useDocuments } from './use-documents'

type Documents = Pick<
  ReturnType<typeof useDocuments>,
  'removeTab' | 'renameTab'
>

// The actions of the project information dialog.
export function useProjectActions(
  selected: Ref<Item | undefined>,
  documents: Documents,
  refresh: () => Promise<void>,
) {
  // Frees the interface when storage does not answer. The action is not repeated; its
  // result shows once it is known.
  const inTime = <T>(work: () => Promise<T>) =>
    answerInTime(work(), () => void refresh())
  // Only waiting for storage is limited, not the work with what it returned.
  const readInTime = <T>(reading: Promise<T>) =>
    answerInTime(reading, () => {}, NOTHING_DONE)

  // Changes the project only if it is still as the user saw it in this item.
  async function changeSeen(
    item: Item,
    change: (seen: Seen) => Promise<ChangeResult>,
  ): Promise<ChangeResult> {
    await saveQueue.flush(item.id)
    if (item.revision) return change({ id: item.id, revision: item.revision })
    const moved = await moveEarlierProject(item.id)
    if (moved) return change(moved)
    // Another tab moved it and may have changed it since, so the user must look again.
    const stored = await storage.read(item.id)
    return { kind: 'refused', current: stored?.entry ?? null }
  }
  function finish() {
    activeDialog.value = ''
    void refresh()
  }
  // Another tab was faster. Shows what is stored now, or that nothing is.
  function showCurrent(current: ProjectEntry | null, consequence: string) {
    if (current) {
      selected.value = { ...current, source: 'Local' }
      void refresh()
    } else finish()
    notify(
      `This project was ${current ? 'changed' : 'deleted'} in another tab. ${consequence}`,
    )
  }

  function rename(item: Item, title: string) {
    return runExclusive(async () => {
      const result = await inTime(() =>
        changeSeen(item, (seen) => storage.rename(seen, title)),
      )
      if (result.kind === 'refused')
        return showCurrent(result.current, 'It was not renamed.')
      lastStored.value = result.entry
      documents.renameTab(item.id, title)
      finish()
    })
  }

  async function readCopy(item: Item) {
    if (item.source !== 'Local')
      return { document: await services.projects.open(item), damaged: false }
    const stored = await readInTime(readStoredProject(item))
    const { document, concerns } = await openStoredProject(stored)
    return { document, damaged: concerns.includes('damaged') }
  }
  function duplicate(item: Item) {
    return runExclusive(async () => {
      const { document, damaged } = await readCopy(item)
      if (
        damaged &&
        !confirm(
          'This project is damaged, and something in it may be wrong. Duplicate it anyway?',
        )
      )
        return
      const copy = withoutCloudLink(document)
      await inTime(() =>
        storeNewProject(
          { ...copy, id: crypto.randomUUID(), title: copy.title + ' copy' },
          item.preview,
        ),
      )
      finish()
    })
  }

  function exportProject(item: Item) {
    return runExclusive(async () => {
      if (item.source === 'Local') {
        // As stored: nothing is lost, even if this version cannot read the file.
        const { entry, file, problem } = await readInTime(readStoredFile(item))
        download(file, projectFilename(entry.title, 'project'))
        if (problem) notify(`Downloaded as stored. ${problem}`)
        return
      }
      const document = await services.projects.open(item)
      const { file } = await packProject(document)
      download(file, projectFilename(document.title, 'project'))
    })
  }

  function remove(item: Item) {
    return runExclusive(async () => {
      let question = 'Delete this project from this browser?'
      let shown = item
      while (confirm(question)) {
        const result = await inTime(() => changeSeen(shown, storage.remove))
        if (result.kind === 'stored') {
          documents.removeTab(item.id)
          return finish()
        }
        const { current } = result
        if (!current) {
          documents.removeTab(item.id)
          return showCurrent(null, 'There was nothing left to delete.')
        }
        shown = { ...current, source: 'Local' }
        selected.value = shown
        void refresh()
        question =
          `“${current.title}” was changed in another tab on ` +
          `${new Date(current.updatedAt).toLocaleString()}. Delete this newer version?`
      }
    })
  }

  return { rename, duplicate, exportProject, remove }
}
