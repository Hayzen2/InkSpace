// The session of the app with a drawing engine on small fake canvases.
import {
  openNow,
  project,
  setup,
} from '../../editor/test-support/engine-test-kit'
import { saveQueue } from '../../session/saving/save-queue'
import {
  createDocument,
  documentChanged,
  engine,
  workspace,
} from '../../session/studio-session'

export async function openStudio() {
  const t = setup()
  t.engine.onDocumentChange = (_, editor) => documentChanged(editor)
  engine.value = t.engine
  return {
    ...t,
    // Opens a project as if it was stored before.
    async open(id: string) {
      await openNow(t, project(id, ['']))
      const document = createDocument(t.engine.activeDocument!, {
        id,
        revision: 'r1',
        title: `Project ${id}`,
        updatedAt: 1,
      })
      workspace.add(document)
      return document
    },
    close() {
      for (const document of workspace.documents.value)
        workspace.remove(document)
      engine.value = undefined
      t.engine.dispose()
    },
  }
}

// Lets the saves of a project wait, as behind a write without an answer.
export function holdSaves(id: string) {
  let release = () => {}
  void saveQueue.inTurn(
    id,
    () => new Promise<void>((resolve) => (release = resolve)),
  )
  return () => release()
}
