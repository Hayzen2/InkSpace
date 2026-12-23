import { shallowRef, watch } from 'vue'
import {
  leaveDocument,
  type LeaveChoice,
  type LeaveSituation,
} from '../session/leave-document'
import { saveQueue } from '../session/save-queue'
import {
  activeDialog,
  binding,
  dirty,
  notify,
  reloadPage,
  save,
  unfinishedWrites,
} from '../session/studio-session'

// Set while the user must decide about changes that are not stored.
export const leaveQuestion = shallowRef<{
  situation: LeaveSituation
  choose(choice: LeaveChoice): void
} | null>(null)

function ask(situation: LeaveSituation, withdrawn?: AbortSignal) {
  // A newer way of leaving replaces an older one.
  leaveQuestion.value?.choose('stay')
  return new Promise<LeaveChoice>((resolve) => {
    const question = {
      situation,
      choose(choice: LeaveChoice) {
        if (leaveQuestion.value === question) leaveQuestion.value = null
        // Back to the document, not to the dialog that wanted to leave it.
        if (choice === 'stay') activeDialog.value = ''
        resolve(choice)
      },
    }
    leaveQuestion.value = question
    withdrawn?.addEventListener('abort', () => question.choose('retry'))
  })
}

// Resolves to false when the user stays in the open document. `current` tells whether
// they still want to leave it.
export function leaveOpenDocument(current: () => boolean = () => true) {
  const startedIn = activeDialog.value
  return leaveDocument({
    save,
    unsaved: () => dirty.value,
    answered: () => saveQueue.flush(binding.value!.projectId),
    async ask(situation, withdrawn) {
      if (!current()) return 'stay'
      if (!startedIn || activeDialog.value === startedIn)
        return ask(situation, withdrawn)
      // The user closed the dialog they were leaving from, which means staying.
      if (situation.kind === 'failed') notify(situation.reason)
      return 'stay'
    },
  })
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

// Also waits for writes of documents that were left before, which a reload would
// cut off.
export async function leaveAndReload() {
  const leaving = await leaveDocument({
    async save() {
      if (dirty.value) return save()
      await writesEnded()
      return 'skipped'
    },
    unsaved: () => dirty.value || unfinishedWrites.value > 0,
    answered: writesEnded,
    ask,
  })
  if (leaving) reloadPage()
}
