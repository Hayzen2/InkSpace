import { shallowRef } from 'vue'
import {
  EARLIER_ARCHIVE_BYTES,
  packProject,
} from '../../persistence/project-files/project-archive'
import { projectFilename } from '../../persistence/project-files/project-filename'
import { CLOSED_MESSAGE } from '../../editor/engine/engine-document'
import { imagesOf } from '../../session/saving/autosave'
import {
  noteOwner,
  sameContent,
  type Owner,
} from '../../session/documents/document-owner'
import { savePreparation } from '../../session/saving/save-preparation'
import {
  activeDialog,
  engine,
  memory,
  notify,
  textLength,
} from '../../session/studio-session'
import type { WorkspaceDocument } from '../../session/documents/workspace-document'
import { download } from '../../shared/download'

// An export can also start from a dialog that must stay open, such as the one shown
// when leaving.
function closeExportDialog() {
  if (activeDialog.value === 'Export artwork') activeDialog.value = ''
}

// Downloads of an open document. They never change its save status.
export function useExport(studio: () => { finish(): void } | undefined) {
  // Packed once, so an emergency download holds the moment the user exported.
  const tooLarge = shallowRef<{
    file: Blob
    title: string
    document: WorkspaceDocument
  } | null>(null)

  async function downloadPNG(document: WorkspaceDocument) {
    if (document.editor.closed) return notify(CLOSED_MESSAGE)
    try {
      studio()?.finish()
      const { title } = document.meta
      const picture = await engine.value!.exportPNG()
      if (document.editor.closed) return
      download(picture, projectFilename(title, 'png'))
      closeExportDialog()
    } catch (error) {
      notify(error)
    }
  }

  // The latest download of each document. Choosing it again for the same content adds
  // no work.
  const running = new WeakMap<
    WorkspaceDocument,
    { owner: Owner; done: Promise<void> }
  >()
  async function downloadProject(document: WorkspaceDocument): Promise<void> {
    if (document.editor.closed) return notify(CLOSED_MESSAGE)
    studio()?.finish()
    const same = running.get(document)
    if (same && sameContent(same.owner)) return same.done
    const own = { owner: noteOwner(document), done: packAndDownload(document) }
    running.set(document, own)
    void own.done.finally(() => {
      if (running.get(document) === own) running.delete(document)
    })
    return own.done
  }

  async function packAndDownload(document: WorkspaceDocument) {
    const { editor } = document
    try {
      // Waits for an undo or redo.
      while (!editor.closed && editor.busy) {
        await editor.whenIdle()
        studio()?.finish()
      }
      if (editor.closed) return
      // Taken now: the user chose this moment, and packing may have to wait.
      const data = editor.serialize()
      const { damaged } = document
      const packed = await memory.whileUsing(imagesOf(data), () =>
        savePreparation.run(async () =>
          editor.closed
            ? null
            : memory.whileHolding('archives', textLength(data), () =>
                packProject(data),
              ),
        ),
      )
      if (!packed || editor.closed) return
      const { file, reopenable } = packed
      if (!reopenable) {
        tooLarge.value = { file, title: data.title, document }
        closeExportDialog()
        return
      }
      download(file, projectFilename(data.title, 'project'))
      closeExportDialog()
      if (damaged) notify('Downloaded. A layer in this project may be wrong.')
      else if (file.size > EARLIER_ARCHIVE_BYTES)
        notify(
          'Downloaded. Earlier versions of Inkspace cannot open files over 25 MiB.',
        )
    } catch (error) {
      console.warn('Inkspace could not export a project.', error)
      notify('The project could not be exported. Nothing was downloaded.')
    }
  }

  function downloadRecovery() {
    const { file, title } = tooLarge.value!
    download(file, projectFilename(title, 'recovery'))
    closeTooLarge()
    notify('Recovery file downloaded. Your project is still not saved.')
  }
  function closeTooLarge() {
    tooLarge.value = null
  }

  return {
    tooLarge,
    downloadPNG,
    downloadProject,
    downloadRecovery,
    closeTooLarge,
  }
}
