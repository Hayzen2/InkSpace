import {
  documentsBesideActive,
  engine,
  notify,
} from '../../session/studio-session'
import { explainStepRefusal } from '../../session/memory/memory-refusal'
import { stepText } from './domain/step-text'

// Undoes or repeats one step. A refusal names the step, because it stays the next one.
export async function moveThroughHistory(way: 'undo' | 'redo') {
  const current = engine.value
  if (!current) return
  const step = current.nextStep(way)
  try {
    await current[way]()
  } catch (error) {
    if (!step) return notify(error)
    const name = `${way === 'undo' ? 'Undo' : 'Redo'} of “${stepText(step)}”`
    notify(explainStepRefusal(error, name, documentsBesideActive()))
  }
}
