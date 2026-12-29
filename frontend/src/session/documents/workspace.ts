import { computed, shallowRef } from 'vue'
import type { DrawingEngine } from '../../editor/engine/drawing-engine'
import type { EngineDocument } from '../../editor/engine/engine-document'
import type { WorkspaceDocument } from './workspace-document'

type WorkspaceEngine = Pick<
  DrawingEngine,
  'activeDocument' | 'documents' | 'show' | 'close'
>

// The one list of open documents, their order, and the active one. Tabs, library and
// saving follow it. The engine only holds the pixels of exactly these documents.
export function createWorkspace(
  engine: () => WorkspaceEngine | undefined,
  options: { checks?: boolean } = {},
) {
  const documents = shallowRef<readonly WorkspaceDocument[]>([])
  const active = shallowRef<WorkspaceDocument | null>(null)
  let keys = 0

  function assertConsistent() {
    if (!options.checks) return
    const held = engine()?.documents() ?? []
    const listed = documents.value.map(({ editor }) => editor)
    if (
      held.length !== listed.length ||
      listed.some((editor) => !held.includes(editor))
    )
      throw new Error('The engine holds other documents than the workspace')
    if ((engine()?.activeDocument ?? null) !== (active.value?.editor ?? null))
      throw new Error('The canvas does not show the active document')
    const projects = documents.value.map(({ binding }) => binding.projectId)
    if (new Set(projects).size !== projects.length)
      throw new Error('A project is open twice')
  }

  // The one shown after `document` was closed: to its right, or else to its left.
  function neighbour(document: WorkspaceDocument) {
    const at = documents.value.indexOf(document)
    return documents.value[at + 1] ?? documents.value[at - 1] ?? null
  }

  return {
    documents: computed(() => documents.value),
    active: computed(() => active.value),
    newKey: () => ++keys,
    neighbour,
    byProject: (id: string) =>
      documents.value.find(({ binding }) => binding.projectId === id),
    byEditor: (editor: EngineDocument | null) =>
      documents.value.find((document) => document.editor === editor),
    has: (document: WorkspaceDocument) => documents.value.includes(document),

    // For a document the engine has just shown, in the same step.
    add(document: WorkspaceDocument) {
      documents.value = [...documents.value, document]
      active.value = document
      assertConsistent()
    },

    // Shows a document that is already open. Changes nothing when that fails.
    activate(document: WorkspaceDocument) {
      engine()!.show(document.editor)
      active.value = document
      assertConsistent()
    },

    // The engine has just shown a newer version, which takes the place of `old`.
    replace(old: WorkspaceDocument, document: WorkspaceDocument) {
      old.leave()
      engine()!.close(old.editor)
      documents.value = documents.value.map((other) =>
        other === old ? document : other,
      )
      active.value = document
      assertConsistent()
    },

    // Shows the neighbour first, and closes nothing when that fails.
    remove(document: WorkspaceDocument) {
      const wasActive = document === active.value
      const next = wasActive ? neighbour(document) : null
      engine()!.close(document.editor, next?.editor)
      document.leave()
      documents.value = documents.value.filter((other) => other !== document)
      if (wasActive) active.value = next
      assertConsistent()
    },
  }
}
export type Workspace = ReturnType<typeof createWorkspace>
