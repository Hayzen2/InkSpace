import { computed, ref, shallowRef, watch } from 'vue'
import { withoutCloudLink } from '../../editor/document/drawing-document'
import {
  cleanTitle,
  copyTitle,
} from '../../features/library/domain/project-title'
import type { useLibrary } from '../../features/library/composables/use-library'
import { moveEarlierProject } from '../../persistence/storage/earlier-projects'
import { packProject } from '../../persistence/project-files/project-archive'
import { projectFilename } from '../../persistence/project-files/project-filename'
import {
  renamedContent,
  storage,
  type ChangeResult,
  type ProjectContent,
  type ProjectEntry,
  type Seen,
} from '../../persistence/storage/project-storage'
import { services, type Item } from '../../services'
import {
  createProjectChanges,
  saveUnconfirmed,
  type ChangeRequest,
  type ChangeState,
  type ChangeSteps,
} from '../../session/project-changes/project-change'
import { projectNews } from '../../session/project-changes/project-news'
import { noteOwner, sameContent } from '../../session/documents/document-owner'
import { createLibraryChanges } from '../../session/project-changes/library-changes'
import { ownWrites } from '../../session/project-changes/own-writes'
import { savePreparation } from '../../session/saving/save-preparation'
import { saveQueue } from '../../session/saving/save-queue'
import { answerInTime, NOTHING_DONE } from '../../session/saving/storage-answer'
import {
  activeDialog,
  countWrite,
  memory,
  notice,
  notify,
  packInPlace,
  runExclusive,
  storeNewProject,
  workspace,
} from '../../session/studio-session'
import type { WorkspaceDocument } from '../../session/documents/workspace-document'
import { download } from '../../shared/download'
import { quotedTitle } from '../../shared/shown-title'
import { readStoredFile, type StoredProject } from '../stored-projects'

// Also the title of the dialog.
export const PROJECT_INFORMATION = 'Project information'

type Library = Pick<
  ReturnType<typeof useLibrary>,
  'items' | 'applyAnswer' | 'applyDeletion' | 'readAgain'
>

// `edited`: the open document was changed since the user decided.
type Deletion = ChangeResult | 'edited'
type Checked<Next> = { next: Next } | { result: ChangeResult }

// What an action may still do when its result arrives.
interface Arrival {
  // The mark of the request, or null for an answer after the user was told that the
  // result is unknown.
  mark: number | null
  // Closes the dialog the action was started from, but no other one.
  close(): void
  // Shows the stored project in that dialog. Returns false when it was closed.
  show(current: ProjectEntry): boolean
  report(message: string): void
}

// Projects of earlier versions have no revision. Moving one keeps its date.
const isSameVersion = (shown: Item, moved: ProjectEntry) =>
  shown.updatedAt === moved.updatedAt

export type DeleteQuestion =
  | 'delete'
  // Another tab stored a newer version after the user decided.
  | 'delete-changed'
  // The open document was changed after the user decided.
  | 'delete-edited'

// The dialog about one project, and the actions it offers.
export function useProjectActions(
  library: Library,
  // Closes the open document of a project that was deleted.
  close: (document: WorkspaceDocument) => void,
) {
  const selected = shallowRef<Item>()
  const openProjects = createLibraryChanges({
    byProject: workspace.byProject,
    close,
    ownWrites,
    save: (content: ProjectContent, seen) =>
      memory.whileHolding('archives', content.file.byteLength, () =>
        countWrite(storage.save(content, seen, { keepThumbnail: true })),
      ),
    remove: (seen) => countWrite(storage.remove(seen)),
  })
  const question = ref<DeleteQuestion | null>(null)
  // Tells one opening of the dialog from the next, also for the same project.
  const opening = ref(0)
  const running = shallowRef<{ opening: number; state: ChangeState } | null>(
    null,
  )
  const state = computed(() =>
    running.value?.opening === opening.value ? running.value.state : null,
  )

  const changes = createProjectChanges({
    news: projectNews,
    async takeTurn(id, done) {
      // A duplicate changes nothing in the project, so its saves need not wait.
      if (done === 'duplicated') return saveQueue.flush(id).then(() => () => {})
      return new Promise((resolve) => {
        void saveQueue.inTurn(
          id,
          () => new Promise<void>((endTurn) => resolve(endTurn)),
        )
      })
    },
    moveEarlier: moveEarlierProject,
    moved(id, entry, mark) {
      if (!entry) return library.readAgain(id)
      library.applyAnswer(id, entry, mark)
      const shown = selected.value
      if (shown?.id !== id || shown.revision !== undefined) return
      if (question.value && !isSameVersion(shown, entry))
        question.value = 'delete-changed'
      selected.value = { ...entry, source: 'Local' }
    },
  })
  const isLocked = computed(
    () => !!selected.value && changes.isLocked(selected.value.id),
  )

  function open(item: Item) {
    // The dialog would show an older message as if it were about this project.
    notice.value = ''
    selected.value = item
    question.value = null
    opening.value++
    activeDialog.value = PROJECT_INFORMATION
  }

  function run<Found, Ready, Result>(
    item: Item,
    done: ChangeRequest<Found, Ready, Result>['done'],
    steps: ChangeSteps<Found, Ready, Result>,
    arrived: (result: Result, arrival: Arrival) => void,
  ) {
    const own = opening.value
    const isShown = () =>
      activeDialog.value === PROJECT_INFORMATION && opening.value === own

    // In the dialog of the action, or once no other dialog is open.
    function report(message: string) {
      if (isShown() || !activeDialog.value) return notify(message)
      const stop = watch(activeDialog, (dialog) => {
        if (dialog) return
        stop()
        notify(message)
      })
    }
    const arrival = (mark: number | null): Arrival => ({
      mark,
      report,
      close() {
        if (isShown()) activeDialog.value = ''
      },
      show(current) {
        if (isShown()) selected.value = { ...current, source: 'Local' }
        return isShown()
      },
    })

    return runExclusive(async () => {
      notice.value = ''
      const change = changes.start({
        id: item.id,
        title: quotedTitle(item.title),
        earlier: item.source === 'Local' && item.revision === undefined,
        done,
        steps,
        onState: (state) => (running.value = { opening: own, state }),
        late(answer) {
          if (answer.kind === 'done') arrived(answer.result, arrival(null))
          else if (answer.kind === 'moved')
            report(`${quotedTitle(item.title)} can be changed again.`)
          else
            report(
              `${quotedTitle(item.title)} was not ${done}. ${answer.error.message}`,
            )
        },
      })
      const stopWatching = watch(
        [activeDialog, opening],
        () => isShown() || change.cancel(),
        { flush: 'sync' },
      )
      try {
        const outcome = await change.done
        if (outcome.kind === 'done')
          arrived(outcome.result, arrival(outcome.mark))
      } catch (error) {
        report((error as Error).message)
      } finally {
        stopWatching()
        running.value = null
      }
    })
  }

  // The project as the user saw it. Null when it may have been changed since: another
  // tab moved it, or a tab with an earlier version saved it again before the move.
  const seenIn = (
    item: Item,
    moved: ProjectEntry | null | undefined,
  ): Seen | null => {
    if (item.revision) return { id: item.id, revision: item.revision }
    return moved && isSameVersion(item, moved) ? moved : null
  }

  function showStored(entry: ProjectEntry, mark: number | null) {
    if (mark === null) library.readAgain(entry.id)
    else library.applyAnswer(entry.id, entry, mark)
  }
  function showDeleted(id: string) {
    library.applyDeletion(id)
    openProjects.markIfOpen(id, null)
  }

  function rename(item: Item, text: string) {
    const title = cleanTitle(text)
    return run(
      item,
      'renamed',
      {
        async check(moved): Promise<Checked<StoredProject>> {
          const seen = seenIn(item, moved)
          const stored = await storage.read(item.id)
          return stored && openProjects.isKnown(seen, stored.entry)
            ? { next: stored }
            : { result: { kind: 'refused', current: stored?.entry ?? null } }
        },
        prepare: async (stored, current) => ({
          seen: stored.entry,
          content: await savePreparation.run(() =>
            memory.whileHolding('archives', stored.file.size, () =>
              renamedContent(stored, title, current),
            ),
          ),
        }),
        store: ({ seen, content }: { seen: Seen; content: ProjectContent }) =>
          openProjects.rename(seen, content),
      },
      (result, { mark, close, show, report }) => {
        if (result.kind === 'stored') {
          showStored(result.entry, mark)
          close()
          if (mark === null) report(`${quotedTitle(item.title)} was renamed.`)
          return
        }
        const { current } = result
        if (current) {
          showStored(current, mark)
          const project = show(current)
            ? 'This project'
            : quotedTitle(item.title)
          report(`${project} was changed in another tab. It was not renamed.`)
          return
        }
        showDeleted(item.id)
        close()
        report(
          `${quotedTitle(item.title)} was deleted in another tab. It was not renamed.`,
        )
      },
    )
  }

  const usedTitles = () =>
    library.items.value
      .filter((item) => item.source === 'Local')
      .map((item) => item.title)

  function duplicateStored(item: Item) {
    return run(
      item,
      'duplicated',
      {
        check: async () =>
          (await storage.entry(item.id)) ? { next: item.id } : { result: null },
        store: (id: string) =>
          countWrite(
            storage.copy(id, (title) => copyTitle(title, usedTitles())),
          ),
      },
      (copy, { mark, close, report }) => {
        close()
        if (copy) {
          showStored(copy, mark)
          if (mark === null) report(`${quotedTitle(copy.title)} was added.`)
          return
        }
        showDeleted(item.id)
        report(
          `${quotedTitle(item.title)} was deleted in another tab. It was not duplicated.`,
        )
      },
    )
  }

  // Samples and mock cloud items have no stored file, so theirs is made first.
  function duplicateOther(item: Item) {
    return run(
      item,
      'duplicated',
      {
        check: async () => ({ next: item }),
        async prepare(item) {
          const document = await services.projects.open(item)
          const copy = {
            ...withoutCloudLink(document),
            id: crypto.randomUUID(),
            title: copyTitle(document.title, usedTitles()),
          }
          return packInPlace(copy, item.preview)
        },
        async store(content: ProjectContent) {
          await storeNewProject(content)
          return content.title
        },
      },
      (title, { mark, close, report }) => {
        close()
        if (mark === null) report(`${quotedTitle(title)} was added.`)
      },
    )
  }
  const duplicate = (item: Item) =>
    item.source === 'Local' ? duplicateStored(item) : duplicateOther(item)

  function remove(item: Item) {
    const open = workspace.byProject(item.id)
    const owner = open && noteOwner(open)
    return run(
      item,
      'deleted',
      {
        async check(moved): Promise<{ next: Seen } | { result: Deletion }> {
          if (owner && !sameContent(owner)) return { result: 'edited' }
          const seen = seenIn(item, moved)
          if (seen) return { next: openProjects.deletable(seen, owner) }
          const current = await storage.entry(item.id)
          return { result: { kind: 'refused', current } }
        },
        store: (seen: Seen): Promise<Deletion> =>
          openProjects.remove(seen, owner),
      },
      (result, { mark, close, show, report }) => {
        if (result === 'edited') {
          question.value = 'delete-edited'
          return
        }
        if (result.kind === 'stored') {
          showDeleted(item.id)
          close()
          if (mark === null) report(`${quotedTitle(item.title)} was deleted.`)
          return
        }
        const { current } = result
        if (current) {
          showStored(current, mark)
          // The new version is only deleted after a new decision.
          if (show(current)) question.value = 'delete-changed'
          else
            report(
              `${quotedTitle(item.title)} was changed in another tab. It was not deleted.`,
            )
          return
        }
        showDeleted(item.id)
        close()
        report(
          `${quotedTitle(item.title)} was deleted in another tab. There was nothing left to delete.`,
        )
      },
    )
  }

  async function exportStored(item: Item) {
    // As stored: nothing is lost, even if this version cannot read the file.
    await answerInTime(
      saveQueue.flush(item.id),
      () => {},
      saveUnconfirmed('exported'),
    )
    const { entry, file, problem } = await answerInTime(
      readStoredFile(item),
      () => {},
      changes.isLocked(item.id)
        ? 'Your browser has not confirmed your last change to this project yet. It was not exported.'
        : NOTHING_DONE,
    )
    download(file, projectFilename(entry.title, 'project'))
    if (problem) notify(`Downloaded as stored. ${problem}`)
  }
  function exportProject(item: Item) {
    return runExclusive(async () => {
      if (item.source === 'Local') return exportStored(item)
      const document = await services.projects.open(item)
      const { file } = await savePreparation.run(() => packProject(document))
      download(file, projectFilename(document.title, 'project'))
    })
  }

  const openDocument = computed<WorkspaceDocument | undefined>(() =>
    selected.value?.source === 'Local'
      ? workspace.byProject(selected.value.id)
      : undefined,
  )

  return {
    selected,
    openDocument,
    opening,
    question,
    state,
    isLocked,
    open,
    rename,
    duplicate,
    exportProject,
    remove,
  }
}
export type ProjectActions = ReturnType<typeof useProjectActions>
