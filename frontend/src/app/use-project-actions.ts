import { packDocument } from '../persistence/project-archive'
import { storage } from '../persistence/project-storage'
import { services, type Item } from '../services'
import type { DrawingDocument } from '../editor/document/drawing-document'
import { saveQueue } from '../session/save-queue'
import {
  activeDialog,
  engine,
  runExclusive,
  save,
} from '../session/studio-session'
import { download } from '../shared/download'
import type { useDocuments } from './use-documents'

type Documents = Pick<
  ReturnType<typeof useDocuments>,
  'removeTab' | 'renameTab' | 'renameOpenDocument'
>

// The actions of the project information dialog.
export function useProjectActions(
  documents: Documents,
  refresh: () => Promise<void>,
) {
  // Reads the project only after its queued writes have landed.
  async function read(item: Item) {
    await saveQueue.flush(item.id)
    return services.projects.open(item)
  }
  function store(data: DrawingDocument, preview?: string) {
    return saveQueue.enqueue({
      id: data.id,
      seq: saveQueue.nextSeq(),
      write: () => storage.save(data, packDocument(data), preview),
    })
  }
  async function finish() {
    activeDialog.value = ''
    await refresh()
  }

  function rename(item: Item, title: string) {
    return runExclusive(async () => {
      await saveQueue.flush(item.id)
      if (engine.value?.meta()?.id === item.id) {
        // Rename through the engine, or its next save would bring the old title
        // back.
        documents.renameOpenDocument(title)
        await save()
      } else {
        const data = await services.projects.open(item)
        data.title = title
        documents.renameTab(item.id, title)
        await store(data, item.preview)
      }
      await finish()
    })
  }

  function duplicate(item: Item) {
    return runExclusive(async () => {
      const data = await read(item)
      data.id = crypto.randomUUID()
      delete data.cloudId
      data.title += ' copy'
      await store(data, item.preview)
      await finish()
    })
  }

  function exportProject(item: Item) {
    return runExclusive(async () => {
      const data = await read(item)
      download(packDocument(data), data.title + '.inkproj')
    })
  }

  function remove(item: Item) {
    return runExclusive(async () => {
      if (!confirm('Delete this project from this browser?')) return
      await storage.remove(item.id)
      documents.removeTab(item.id)
      await finish()
    })
  }

  return { rename, duplicate, exportProject, remove }
}
