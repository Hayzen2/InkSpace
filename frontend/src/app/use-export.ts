import { shallowRef } from 'vue'
import {
  EARLIER_ARCHIVE_BYTES,
  packProject,
} from '../persistence/project-archive'
import { projectFilename } from '../persistence/project-filename'
import {
  activeDialog,
  documentMeta,
  engine,
  mayBeDamaged,
  notify,
} from '../session/studio-session'
import { download } from '../shared/download'

// An export can also start from a dialog that must stay open, such as the one shown
// when leaving.
function closeExportDialog() {
  if (activeDialog.value === 'Export artwork') activeDialog.value = ''
}

// Downloads of the open document. They never change its save status.
export function useExport(studio: () => { finish(): void } | undefined) {
  // Packed once, so an emergency download holds the moment the user exported.
  const tooLarge = shallowRef<{ file: Blob; title: string } | null>(null)

  async function downloadPNG() {
    try {
      studio()?.finish()
      const { title } = documentMeta.value!
      download(await engine.value!.exportPNG(), projectFilename(title, 'png'))
      closeExportDialog()
    } catch (error) {
      notify(error)
    }
  }

  async function downloadProject() {
    try {
      const open = engine.value!
      const session = open.session()
      const isOpen = () => !open.disposed && open.session() === session
      // Ends a stroke, and waits for an undo or redo.
      do {
        studio()?.finish()
        await open.whenIdle()
      } while (isOpen() && open.state() !== 'idle')
      if (!isOpen()) return
      const data = open.serialize()
      const damaged = mayBeDamaged.value
      const { file, reopenable } = await packProject(data)
      if (!isOpen()) return
      if (!reopenable) {
        tooLarge.value = { file, title: data.title }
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
