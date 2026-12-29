import { computed, shallowRef, watch } from 'vue'
import {
  isSafeToClose,
  settleAll,
  settleDocument,
  stillDecided,
  type Decision,
  type LeaveChoice,
  type LeaveQuestion,
} from '../../session/documents/leave-document'
import {
  activeDialog,
  activeDocument,
  notify,
  openRequests,
  reloadPage,
  unfinishedWrites,
  workspace,
} from '../../session/studio-session'
import type { WorkspaceDocument } from '../../session/documents/workspace-document'
import { autosaveEnabled } from '../../shared/preferences'

// A save that takes longer is shown, with a way to stop waiting.
const SHOW_WAITING_MS = 400

export interface OpenQuestion extends LeaveQuestion {
  readonly answered: Promise<LeaveChoice>
  choose(choice: LeaveChoice): void
}

// Closing documents and reloading the page, with the questions about what would be
// lost.
export function useClosing(
  studio: () => { finish(): void } | undefined,
  // Runs after a document was closed. `active` is the shown document, or null after the
  // last one, and `changed` tells whether it was not shown before.
  closed: (active: WorkspaceDocument | null, changed: boolean) => void,
) {
  const question = shallowRef<OpenQuestion | null>(null)
  // Every close or reload that waits for saves. The latest one is shown.
  const waits = shallowRef<readonly { cancel(): void }[]>([])
  const waiting = computed(() => waits.value.at(-1) ?? null)
  const closing = new Map<WorkspaceDocument, Promise<void>>()

  async function ask(
    about: LeaveQuestion,
    from: string,
    withdrawn: AbortSignal,
    cancelled: () => boolean,
  ): Promise<LeaveChoice> {
    // An open question stays until it is answered. Another one in its place could get
    // an answer that was meant for the first document.
    while (question.value) await question.value.answered
    if (cancelled()) return 'stay'
    if (withdrawn.aborted) return 'again'
    let resolve: (choice: LeaveChoice) => void
    const own: OpenQuestion = {
      ...about,
      answered: new Promise((answer) => (resolve = answer)),
      choose(choice) {
        if (question.value === own) question.value = null
        // Back to the document, not to the dialog that wanted to leave it. One that was
        // opened later may hold values that the user typed.
        if (choice === 'stay' && activeDialog.value === from)
          activeDialog.value = ''
        resolve(choice)
      },
    }
    question.value = own
    withdrawn.addEventListener('abort', () => own.choose('again'))
    return own.answered
  }

  // Runs steps that wait for saves. Cancelling them is the same as staying. `from` is
  // the dialog in which the user wanted to leave.
  async function cancellable<T>(
    work: (steps: Parameters<typeof settleDocument>[1]) => Promise<T>,
    stay: T,
    from: string,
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
    const timer = setTimeout(
      () => (waits.value = [...waits.value, own]),
      SHOW_WAITING_MS,
    )
    try {
      return await Promise.race([
        work({
          autosaves: () => autosaveEnabled.value,
          cancelled: () => cancelled,
          ask: (about, withdrawn) =>
            ask(about, from, withdrawn, () => cancelled),
        }),
        stopped,
      ])
    } finally {
      clearTimeout(timer)
      waits.value = waits.value.filter((other) => other !== own)
    }
  }

  // Throws and closes nothing when the neighbour cannot be shown.
  function remove(document: WorkspaceDocument) {
    const wasActive = document === activeDocument.value
    workspace.remove(document)
    closed(activeDocument.value, wasActive)
  }

  async function settleAndRemove(
    document: WorkspaceDocument,
    decided?: Decision,
  ) {
    const from = activeDialog.value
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
          from,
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
      activeDialog.value,
    )
    return leaving
  }

  return { question, waiting, close, remove, reload }
}
