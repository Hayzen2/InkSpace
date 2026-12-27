import { shallowRef, watch } from 'vue'
import {
  isSafeToClose,
  settleAll,
  settleDocument,
  stillDecided,
  type Decision,
  type LeaveChoice,
  type LeaveQuestion,
} from '../session/leave-document'
import {
  activeDialog,
  activeDocument,
  notify,
  openRequests,
  reloadPage,
  unfinishedWrites,
  versionCheck,
  workspace,
} from '../session/studio-session'
import type { WorkspaceDocument } from '../session/workspace-document'
import { autosaveEnabled } from '../shared/preferences'

// A save that takes longer is shown, with a way to stop waiting.
const SHOW_WAITING_MS = 400

export interface OpenQuestion extends LeaveQuestion {
  choose(choice: LeaveChoice): void
}

// Closing documents and reloading the page, with the questions about what would be
// lost.
export function useClosing(
  studio: () => { finish(): void } | undefined,
  // Runs after a document was closed. `next` is null after the last one.
  closed: (next: WorkspaceDocument | null) => void,
) {
  const question = shallowRef<OpenQuestion | null>(null)
  // A close or reload that waits for saves.
  const waiting = shallowRef<{ cancel(): void } | null>(null)
  const closing = new Map<WorkspaceDocument, Promise<void>>()

  function ask(about: LeaveQuestion, withdrawn: AbortSignal) {
    // A newer way of leaving replaces an older one.
    question.value?.choose('stay')
    return new Promise<LeaveChoice>((resolve) => {
      const own: OpenQuestion = {
        ...about,
        choose(choice) {
          if (question.value === own) question.value = null
          // Back to the document, not to the dialog that wanted to leave it.
          if (choice === 'stay') activeDialog.value = ''
          resolve(choice)
        },
      }
      question.value = own
      withdrawn.addEventListener('abort', () => own.choose('again'))
    })
  }

  // Runs steps that wait for saves. Cancelling them is the same as staying.
  async function cancellable<T>(
    work: (steps: Parameters<typeof settleDocument>[1]) => Promise<T>,
    stay: T,
  ): Promise<T> {
    let cancelled = false
    let cancel = () => {}
    const stopped = new Promise<T>((resolve) => {
      cancel = () => {
        cancelled = true
        resolve(stay)
      }
    })
    const own = { cancel: () => cancel() }
    const timer = setTimeout(() => (waiting.value = own), SHOW_WAITING_MS)
    try {
      return await Promise.race([
        work({
          autosaves: () => autosaveEnabled.value,
          cancelled: () => cancelled,
          ask,
        }),
        stopped,
      ])
    } finally {
      clearTimeout(timer)
      if (waiting.value === own) waiting.value = null
    }
  }

  function remove(document: WorkspaceDocument) {
    const next = workspace.neighbour(document)
    const wasActive = document === activeDocument.value
    workspace.remove(document)
    if (wasActive && next) versionCheck.check(next)
    closed(activeDocument.value)
  }

  async function settleAndRemove(
    document: WorkspaceDocument,
    decided?: Decision,
  ) {
    for (;;) {
      if (document === activeDocument.value) studio()?.finish()
      const result =
        decided ??
        (await cancellable(
          (steps) =>
            settleDocument(document, steps, {
              leaving: 'closing',
              several: false,
            }),
          'stay',
        ))
      if (result === 'stay') return
      // A document chosen meanwhile is shown first, so closing cannot stop it.
      if (document === activeDocument.value) await openRequests.settled()
      if (!workspace.has(document)) return
      // Do not await between this check and the removal.
      const isDecided =
        result === 'safe'
          ? isSafeToClose(document)
          : stillDecided(document, result)
      if (isDecided && !document.editor.busy) return remove(document)
      decided = undefined
    }
  }

  // `decided` is what the user already chose for the state the document is in.
  async function close(document: WorkspaceDocument, decided?: Decision) {
    if (closing.has(document)) return closing.get(document)
    try {
      if (document !== activeDocument.value && isSafeToClose(document))
        return remove(document)
      openRequests.replace()
      const run = settleAndRemove(document, decided)
      closing.set(document, run)
      await run
    } catch (error) {
      // The neighbour could not be shown, so everything stayed as it was.
      notify(error)
    } finally {
      closing.delete(document)
    }
  }

  function writesEnded() {
    return new Promise<void>((resolve) => {
      const stop = watch(
        unfinishedWrites,
        (count) => {
          if (count) return
          resolve()
          queueMicrotask(() => stop())
        },
        { immediate: true },
      )
    })
  }

  // Also waits for writes of closed documents, which a reload would cut off.
  async function reload() {
    studio()?.finish()
    const leaving = await cancellable(
      (steps) =>
        settleAll(
          () => workspace.documents.value,
          { count: () => unfinishedWrites.value, ended: writesEnded },
          steps,
        ).then((leaving) => {
          // In the same step as the last check.
          if (leaving) reloadPage()
          return leaving
        }),
      false,
    )
    return leaving
  }

  return { question, waiting, close, reload }
}
