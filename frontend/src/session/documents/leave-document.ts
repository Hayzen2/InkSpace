import { watch } from 'vue'
import { SAVE_FAILED } from '../saving/autosave'
import { noteOwner, sameContent, type Owner } from './document-owner'
import { ANSWER_LIMIT_MS, delay } from '../saving/storage-answer'
import type { WorkspaceDocument } from './workspace-document'

// Why closing a document could lose something.
export type UnsafeReason =
  // A layer may hold wrong pixels, so nothing can be saved.
  | 'damaged'
  // The stored project was changed or deleted elsewhere.
  | 'changed'
  | 'deleted'
  // A write has no answer. It may still succeed.
  | 'unanswered'
  | 'failed'
  | 'unsaved'

export type LeaveChoice =
  | 'save'
  // Look again: the user waited or solved the problem.
  | 'again'
  // Give up what is not stored.
  | 'discard'
  | 'stay'

export interface LeaveQuestion {
  // Null for writes of documents that were closed before.
  document: WorkspaceDocument | null
  reasons: UnsafeReason[]
  leaving: 'closing' | 'reloading'
  // Whether the question is about one of several documents.
  several: boolean
}

export interface LeaveSteps {
  autosaves(): boolean
  // The user stopped waiting. Nothing more may be saved, asked or left.
  cancelled(): boolean
  // The signal withdraws the question, because its reasons changed.
  ask(question: LeaveQuestion, withdrawn: AbortSignal): Promise<LeaveChoice>
}

// Everything that applies, the most limiting reason first. Empty when nothing would be
// lost, except by a save or copy that is still being made.
export function unsafeReasons(document: WorkspaceDocument): UnsafeReason[] {
  const { binding } = document
  const reasons: UnsafeReason[] = []
  if (document.damaged) reasons.push('damaged')
  if (binding.refused) reasons.push(binding.current ? 'changed' : 'deleted')
  if (binding.unanswered) reasons.push('unanswered')
  else if (document.dirty && document.progress === SAVE_FAILED)
    reasons.push('failed')
  if (document.dirty && !reasons.length) reasons.push('unsaved')
  return reasons
}

// The one rule for closing, reloading and the warning of the browser.
export const isSafeToClose = (document: WorkspaceDocument) =>
  !unsafeReasons(document).length && !document.isPending()

const keyOf = (reasons: UnsafeReason[]) => reasons.join()
// A question about a document that was closed meanwhile has no use any more.
const questionKey = (document: WorkspaceDocument) =>
  document.binding.open ? keyOf(unsafeReasons(document)) : 'closed'

function until(condition: () => boolean) {
  let stop = () => {}
  const reached = new Promise<void>((resolve) => {
    stop = watch(condition, (is) => is && resolve(), {
      immediate: true,
      flush: 'sync',
    })
  })
  return { reached, stop: () => stop() }
}

// Waits for the running saves, but not for silent storage.
async function savesEnded(document: WorkspaceDocument) {
  const silent = until(() => document.binding.unanswered)
  await Promise.race([document.settled(), silent.reached])
  silent.stop()
}

export interface Decision {
  owner: Owner
  key: string
}
export const decisionAbout = (document: WorkspaceDocument): Decision => ({
  owner: noteOwner(document),
  key: keyOf(unsafeReasons(document)),
})
// A decision counts only for the state it was made for.
export const stillDecided = (
  document: WorkspaceDocument,
  { owner, key }: Decision,
) => sameContent(owner) && keyOf(unsafeReasons(document)) === key

async function askWhile(
  steps: LeaveSteps,
  question: LeaveQuestion,
  reasons: () => string,
): Promise<LeaveChoice | 'withdrawn'> {
  const key = reasons()
  const withdrawn = new AbortController()
  const changed = until(() => reasons() !== key)
  void changed.reached.then(() => withdrawn.abort())
  try {
    const choice = await steps.ask(question, withdrawn.signal)
    return choice === 'again' && withdrawn.signal.aborted ? 'withdrawn' : choice
  } finally {
    changed.stop()
  }
}

// Saves a document or asks about it, until it can be closed. A decision to give up
// changes is returned, and the caller must check it again before acting on it.
export async function settleDocument(
  document: WorkspaceDocument,
  steps: LeaveSteps,
  situation: Pick<LeaveQuestion, 'leaving' | 'several'>,
): Promise<'safe' | 'stay' | Decision> {
  let mustSave = false
  for (;;) {
    if (document.editor.busy) await document.editor.whenIdle()
    if (document.editor.closed || steps.cancelled()) return 'stay'
    const reasons = unsafeReasons(document)
    const key = keyOf(reasons)
    if (!reasons.length && !document.isPending()) return 'safe'
    if (
      !reasons.length ||
      mustSave ||
      (key === 'unsaved' && steps.autosaves())
    ) {
      mustSave = false
      // A failure shows in the state of the document.
      if (reasons.length) document.save().catch(() => {})
      await savesEnded(document)
      continue
    }
    const decision = decisionAbout(document)
    const choice = await askWhile(
      steps,
      { document, reasons, ...situation },
      () => questionKey(document),
    )
    if (choice === 'stay') return 'stay'
    if (choice === 'discard' && stillDecided(document, decision))
      return decision
    if (choice === 'save') mustSave = true
    // "Keep waiting": the same question would come back at once.
    if (choice === 'again' && document.binding.unanswered)
      await Promise.race([document.settled(), delay(ANSWER_LIMIT_MS)])
  }
}

// Goes through all documents before the page is reloaded. Nothing is released, and
// what the user gives up is only noted, so they can still stay. When this resolves to
// true, the page must be reloaded in the same step.
export async function settleAll(
  documents: () => readonly WorkspaceDocument[],
  // Writes without an answer, including those of closed documents.
  unfinished: { count(): number; ended(): Promise<void> },
  steps: LeaveSteps,
): Promise<boolean> {
  const decisions = new Map<WorkspaceDocument, Decision>()
  let gaveUpWaiting = false
  for (;;) {
    if (steps.cancelled()) return false
    const several = documents().length > 1
    const open = documents().find((document) => {
      const decision = decisions.get(document)
      return (
        !isSafeToClose(document) &&
        !(decision && stillDecided(document, decision))
      )
    })
    if (open) {
      const result = await settleDocument(open, steps, {
        leaving: 'reloading',
        several,
      })
      if (result === 'stay') {
        if (documents().includes(open)) return false
        // It was closed meanwhile, so nobody chose to stay.
        continue
      }
      if (result !== 'safe') decisions.set(open, result)
      continue
    }
    const known = documents().filter(({ binding }) => binding.unanswered).length
    if (gaveUpWaiting || unfinished.count() <= known) return true
    const ended = await Promise.race([
      unfinished.ended().then(() => true),
      delay(ANSWER_LIMIT_MS).then(() => false),
    ])
    if (ended || steps.cancelled()) continue
    const choice = await askWhile(
      steps,
      {
        document: null,
        reasons: ['unanswered'],
        leaving: 'reloading',
        several,
      },
      () => (unfinished.count() ? 'unanswered' : ''),
    )
    if (choice === 'stay') return false
    if (choice === 'discard') gaveUpWaiting = true
  }
}
