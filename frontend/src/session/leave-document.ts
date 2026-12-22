import type { SaveOutcome } from './autosave'
import { ANSWER_LIMIT_MS, delay } from './storage-answer'

// Why the last changes of a document are not stored.
export type LeaveSituation =
  | { kind: 'failed'; reason: string }
  // Changed or deleted elsewhere.
  | { kind: 'refused' }
  | { kind: 'damaged' }
  | { kind: 'unanswered' }

export type LeaveChoice =
  // Look again: the user waited or resolved the problem.
  | 'retry'
  // Give up the changes.
  | 'leave'
  | 'stay'

export interface LeaveSteps {
  save(): Promise<SaveOutcome>
  unsaved(): boolean
  // Resolves when the running write has ended.
  answered(): Promise<void>
  // The signal withdraws the question because the answer arrived.
  ask(situation: LeaveSituation, withdrawn: AbortSignal): Promise<LeaveChoice>
}

// Null when everything is stored.
async function storeChanges(steps: LeaveSteps): Promise<LeaveSituation | null> {
  while (steps.unsaved()) {
    const saving = steps.save()
    let outcome: SaveOutcome
    try {
      outcome = await Promise.race([
        saving,
        delay(ANSWER_LIMIT_MS).then(() => 'unanswered' as const),
      ])
    } catch (error) {
      return { kind: 'failed', reason: (error as Error).message }
    }
    if (outcome === 'refused' || outcome === 'unanswered') {
      // The race may be lost, so nobody else handles a late failure.
      saving.catch(() => {})
      return { kind: outcome }
    }
    if (outcome === 'paused') return { kind: 'damaged' }
    // No document is left to save.
    if (outcome === 'clean' || outcome === 'superseded') return null
  }
  return null
}

// The one decision for every way of leaving a document. Returns false when the user
// stays. Changes that are not stored are only given up when the user says so.
export async function leaveDocument(steps: LeaveSteps): Promise<boolean> {
  for (;;) {
    const situation = await storeChanges(steps)
    if (!situation) return true
    const withdrawn = new AbortController()
    if (situation.kind === 'unanswered')
      void steps.answered().then(() => withdrawn.abort())
    const choice = await steps.ask(situation, withdrawn.signal)
    if (choice !== 'retry') return choice === 'leave'
    if (situation.kind === 'unanswered')
      await Promise.race([steps.answered(), delay(ANSWER_LIMIT_MS)])
  }
}
