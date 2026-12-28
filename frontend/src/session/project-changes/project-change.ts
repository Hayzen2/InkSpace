import { shallowReactive } from 'vue'
import type { ProjectEntry } from '../../persistence/storage/project-storage'
import type { ProjectNews } from './project-news'
import { ANSWER_LIMIT_MS, delay, NOTHING_DONE } from '../saving/storage-answer'

export type ChangeState =
  // Waits for earlier saves and reads. Writes nothing.
  | 'checking'
  // Moves a project of an earlier version. This writes, before the change itself.
  | 'moving'
  // Works on what was read, without storage.
  | 'preparing'
  // The transaction of the change was requested and can no longer be stopped.
  | 'storing'

export interface ChangeSteps<Checked, Ready, Result> {
  // Only reads. Returns a result when there is nothing left to store. `moved` is what
  // the move returned, or undefined when none was needed.
  check(
    moved: ProjectEntry | null | undefined,
  ): Promise<{ next: Checked } | { result: Result }>
  // `current` turns false for good once the change has ended.
  prepare?(checked: Checked, current: () => boolean): Promise<Ready>
  store(ready: Ready): Promise<Result>
}

// What storage answered after the user was told that the result is unknown.
export type LateAnswer<Result> =
  // Only the move was still open. The change itself never follows.
  | { kind: 'moved' }
  | { kind: 'done'; result: Result }
  | { kind: 'failed'; error: Error }

export interface ChangeRequest<Checked, Ready, Result> {
  id: string
  // In quotation marks, for messages.
  title: string
  // Whether the project still has to be moved from an earlier version.
  earlier: boolean
  // For messages: "It was not renamed."
  done: 'renamed' | 'duplicated' | 'deleted'
  steps: ChangeSteps<Checked, Ready, Result>
  onState(state: ChangeState): void
  // Called at most once.
  late(answer: LateAnswer<Result>): void
}

export type ChangeOutcome<Result> =
  // `mark` belongs to the request that returned the result (see project-news).
  { kind: 'done'; result: Result; mark: number } | { kind: 'cancelled' }

export interface RunningChange<Result> {
  // Rejects with a message for the user.
  readonly done: Promise<ChangeOutcome<Result>>
  // False when storing has started or the change has ended. It then only goes on
  // without a dialog.
  cancel(): boolean
}

const STILL_WAITING =
  'Inkspace is still waiting for the result of your last change to this project.'
export const saveUnconfirmed = (done: string) =>
  `Your browser has not confirmed the last save of this project yet. It was not ${done}.`

const SILENT = Symbol()
const CANCELLED = Symbol()

// Runs a change of a stored project step by step. Until storing starts, it can be
// cancelled or given up without having changed the project.
export function createProjectChanges(deps: {
  news: Pick<ProjectNews, 'start'>
  // Resolves when the saves of this tab that came before have ended. Until the
  // returned function is called, no later save of the project starts.
  takeTurn(
    id: string,
    done: ChangeRequest<unknown, unknown, unknown>['done'],
  ): Promise<() => void>
  moveEarlier(id: string): Promise<ProjectEntry | null>
  moved(id: string, entry: ProjectEntry | null, mark: number): void
}) {
  // Projects with a write that has no answer. A second change would only be queued
  // behind it, and a duplicate would then be stored twice.
  const locked = shallowReactive(new Set<string>())

  function lockUntilAnswered(id: string, write: Promise<unknown>) {
    locked.add(id)
    const unlock = () => void locked.delete(id)
    write.then(unlock, unlock)
  }

  function start<Checked, Ready, Result>(
    request: ChangeRequest<Checked, Ready, Result>,
  ): RunningChange<Result> {
    const { id, title, done, steps } = request
    let ended = false
    let storing = false
    let stop = () => {}
    // Writes that may still have no answer when the change has ended for the user.
    const writes: Promise<unknown>[] = []
    const cancelled = new Promise<typeof CANCELLED>(
      (resolve) => (stop = () => resolve(CANCELLED)),
    )

    // Without a message, waiting has no limit.
    async function answerOf<T>(work: Promise<T>, whenSilent?: string) {
      const answers: Promise<T | symbol>[] = [work, cancelled]
      if (whenSilent) answers.push(delay(ANSWER_LIMIT_MS).then(() => SILENT))
      const answer = await Promise.race(answers)
      if (ended) throw CANCELLED
      if (answer === SILENT) throw new Error(whenSilent)
      return answer as T
    }

    async function move() {
      request.onState('moving')
      const mark = deps.news.start()
      const moving = deps
        .moveEarlier(id)
        .then((entry) => (deps.moved(id, entry, mark), entry))
      writes.push(moving)
      let answered = false
      moving.then(
        () => (answered = true),
        () => (answered = true),
      )
      try {
        return await answerOf(
          moving,
          `Your browser has not confirmed yet that ${title} was moved to the current library. It was not ${done}.`,
        )
      } catch (error) {
        if (!answered) {
          lockUntilAnswered(id, moving)
          // A cancelled change needs no report; the project just stays locked.
          if (error !== CANCELLED)
            moving.then(
              () => request.late({ kind: 'moved' }),
              (error: Error) => request.late({ kind: 'failed', error }),
            )
        }
        throw error
      }
    }

    async function store(ready: Ready): Promise<ChangeOutcome<Result>> {
      storing = true
      request.onState('storing')
      const mark = deps.news.start()
      const write = steps.store(ready)
      writes.push(write)
      const answer = await Promise.race([
        write,
        delay(ANSWER_LIMIT_MS).then(() => SILENT),
      ])
      if (answer !== SILENT)
        return { kind: 'done', result: answer as Result, mark }
      lockUntilAnswered(id, write)
      write.then(
        (result) => request.late({ kind: 'done', result }),
        (error: Error) => request.late({ kind: 'failed', error }),
      )
      throw new Error(
        `Your browser’s storage is not responding. Inkspace does not know yet whether ${title} was ${done}.`,
      )
    }

    async function perform(): Promise<ChangeOutcome<Result>> {
      if (locked.has(id)) throw new Error(STILL_WAITING)
      request.onState('checking')
      const turn = deps.takeTurn(id, done)
      try {
        await answerOf(turn, saveUnconfirmed(done))
        return await performInTurn()
      } finally {
        void Promise.allSettled(writes)
          .then(() => turn)
          .then((endTurn) => endTurn())
      }
    }

    async function performInTurn(): Promise<ChangeOutcome<Result>> {
      let moved: ProjectEntry | null | undefined
      if (request.earlier) {
        moved = await move()
        request.onState('checking')
      }
      const mark = deps.news.start()
      const checked = await answerOf(steps.check(moved), NOTHING_DONE)
      if ('result' in checked)
        return { kind: 'done', result: checked.result, mark }
      let ready = checked.next as unknown as Ready
      if (steps.prepare) {
        request.onState('preparing')
        ready = await answerOf(steps.prepare(checked.next, () => !ended))
      }
      return store(ready)
    }

    return {
      done: perform()
        .catch((error): ChangeOutcome<Result> => {
          if (error !== CANCELLED) throw error
          return { kind: 'cancelled' }
        })
        .finally(() => (ended = true)),
      cancel() {
        if (ended || storing) return false
        ended = true
        stop()
        return true
      },
    }
  }

  return { start, isLocked: (id: string) => locked.has(id) }
}
