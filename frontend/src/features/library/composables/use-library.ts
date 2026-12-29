import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import {
  findEarlierProjects,
  moveEarlierProject,
  readEarlierProject,
  recoverEarlierProject,
} from '../../../persistence/storage/earlier-projects'
import {
  markStartup,
  restartStartupMarks,
} from '../../../persistence/storage/library-startup-marks'
import { onChangeElsewhere } from '../../../persistence/storage/project-changes'
import {
  isNewerDatabase,
  onDatabaseBlocked,
} from '../../../persistence/storage/project-database'
import {
  storage,
  type ProjectEntry,
} from '../../../persistence/storage/project-storage'
import { services, type Item } from '../../../services'
import { projectNews } from '../../../session/project-changes/project-news'
import { lastStored } from '../../../session/studio-session'
import { byNewest } from '../domain/library-view'

const SLOW_STORAGE_MS = 4000

// Why the projects are not shown yet.
export type LibraryWait = 'opening' | 'slow' | 'blocked'

const localItem = (entry: ProjectEntry): Item => ({ ...entry, source: 'Local' })

// The one list of projects, for the lifetime of the app. `shown` tells whether the
// current page shows it.
export function useLibrary(account: () => string, shown: () => boolean) {
  // Unchanged projects keep their object, so their cards are left alone.
  const stored = shallowRef<Item[]>([])
  // Projects of an earlier version that could not be moved. They are still listed.
  const stuck = shallowRef<Item[]>([])
  const cloud = shallowRef<Item[]>([])
  const storageError = ref('')
  const cloudError = ref('')
  // Projects that a tab with an earlier version saved after they were moved.
  const late = ref<string[]>([])
  const newer = ref(false)
  // Whether every local project is known. Until then the library is never called empty.
  const complete = ref(false)
  // Whether a project changed since the list was read. An empty list may then be wrong,
  // because reading that project alone can fail or take long.
  const changedSinceList = ref(false)
  const blocked = ref(false)
  const slow = ref(false)

  const items = computed<Item[]>(() => [
    ...stored.value,
    ...stuck.value,
    ...cloud.value,
  ])
  const wait = computed<LibraryWait | null>(() => {
    const known =
      complete.value && !(changedSinceList.value && !stored.value.length)
    if (known || storageError.value) return null
    return blocked.value ? 'blocked' : slow.value ? 'slow' : 'opening'
  })
  const error = computed(() => storageError.value || cloudError.value)

  onDatabaseBlocked(() => (blocked.value = true))

  // Shows what is known about one project. Null: it is not stored any more.
  function applyChange(id: string, entry: ProjectEntry | null) {
    const others = stored.value.filter((item) => item.id !== id)
    stored.value = entry ? [localItem(entry), ...others].sort(byNewest) : others
    if (entry) stuck.value = stuck.value.filter((item) => item.id !== id)
    // The project that is still unread may be the only one left.
    if (changedSinceList.value && !stored.value.length && isShown() && !listing)
      void refreshLocal()
  }
  // For a result of this tab or a single read, requested at `mark`.
  function applyAnswer(id: string, entry: ProjectEntry | null, mark: number) {
    if (projectNews.accept(id, mark)) applyChange(id, entry)
    else readAgain(id)
  }
  // A deletion is final, whatever else was requested before.
  function applyDeletion(id: string) {
    projectNews.heard(id)
    applyChange(id, null)
    stuck.value = stuck.value.filter((item) => item.id !== id)
  }

  // Projects to read by themselves. Reading one after the other turns many messages
  // about one project into one read.
  const waiting = new Set<string>()
  const isShown = () => shown() && !document.hidden
  let listing = false
  let reader = 0
  let reading = false
  function readAgain(id: string) {
    changedSinceList.value = true
    // Every visit reads the whole list, so a hidden library needs nothing else.
    if (!isShown()) return
    waiting.add(id)
    if (!reading && !listing) readAllWaiting()
  }
  function readAllWaiting() {
    // Unlike a single read, reading the list also explains slow storage and failures.
    if (stored.value.length) void readWaiting()
    else void refreshLocal()
  }
  async function readWaiting() {
    const own = ++reader
    reading = true
    try {
      for (const id of waiting) {
        if (own !== reader || !isShown()) break
        // Taken out first: a message during the read must cause another one.
        waiting.delete(id)
        const mark = projectNews.start()
        const entry = await storage.entry(id)
        if (projectNews.accept(id, mark)) applyChange(id, entry)
        else readAgain(id)
      }
    } catch (error) {
      // The next visit reads the whole list.
      console.warn('Inkspace could not read a project.', error)
    } finally {
      if (own === reader) reading = false
    }
  }

  watch(
    lastStored,
    (stored) =>
      stored && applyAnswer(stored.entry.id, stored.entry, stored.mark),
    // Two results in the same moment must not become one.
    { flush: 'sync' },
  )
  onChangeElsewhere((id) => {
    projectNews.heard(id)
    readAgain(id)
  })
  // Tabs with an earlier version send no messages.
  document.addEventListener('visibilitychange', () => {
    if (isShown()) void refreshLocal()
  })

  // One project at a time, so a large library does not need room for a second copy.
  // Resolves to true when another tab moved some of them, which are not shown here yet.
  async function moveEarlierProjects() {
    const found = await findEarlierProjects()
    const unmoved: { item: Item; mark: number }[] = []
    let movedElsewhere = false
    for (const id of found.waiting) {
      const mark = projectNews.start()
      try {
        const entry = await moveEarlierProject(id)
        if (entry) applyAnswer(id, entry, mark)
        else movedElsewhere = true
      } catch (error) {
        console.warn('Inkspace could not move a project.', error)
        const earlier = await readEarlierProject(id)
        if (earlier)
          unmoved.push({ item: { ...earlier.entry, source: 'Local' }, mark })
      }
    }
    // An action of the user may have moved or deleted some of them since.
    stuck.value = unmoved
      .filter(
        ({ item, mark }) => !projectNews.outdatedSince(mark).includes(item.id),
      )
      .map(({ item }) => item)
    late.value = found.late
    return movedElsewhere
  }
  let moving: Promise<boolean> | null = null

  let latest = 0
  // Resolves to false when a newer refresh took over.
  async function showList(id: number) {
    listing = true
    // The list holds what was asked for one by one. A silent read is not waited for.
    waiting.clear()
    reader++
    reading = false
    const mark = projectNews.start()
    let entries: ProjectEntry[]
    try {
      entries = await storage.list()
    } finally {
      if (id === latest) listing = false
    }
    if (id !== latest) return false
    const outdated = projectNews.outdatedSince(mark)
    projectNews.acceptList()
    // Of these projects, something newer is shown already.
    stored.value = [
      ...entries.filter((entry) => !outdated.includes(entry.id)).map(localItem),
      ...stored.value.filter((item) => outdated.includes(item.id)),
    ].sort(byNewest)
    changedSinceList.value = false
    // Also those that had to wait for the list, which may be older than their change.
    const unread = [...outdated, ...waiting]
    if (unread.length) changedSinceList.value = true
    unread.forEach((id) => waiting.add(id))
    if (waiting.size && isShown()) readAllWaiting()
    return true
  }
  async function refreshLocal() {
    const id = ++latest
    // Lets a new attempt after a failure record its stages.
    if (storageError.value) restartStartupMarks()
    storageError.value = ''
    slow.value = false
    const slowTimer = setTimeout(() => {
      if (id === latest) slow.value = true
    }, SLOW_STORAGE_MS)
    try {
      if (!(await showList(id))) return
      markStartup('list-read')
      blocked.value = false
      newer.value = isNewerDatabase()
      moving ??= moveEarlierProjects().finally(() => (moving = null))
      const movedElsewhere = await moving
      // A newer refresh shows its own list, or its own error.
      if (id !== latest) return
      if (movedElsewhere && !(await showList(id))) return
      complete.value = true
      await nextTick()
      markStartup('list-shown')
    } catch (error) {
      if (id !== latest) return
      console.warn('Inkspace could not read the library.', error)
      storageError.value = (error as Error).message
    } finally {
      clearTimeout(slowTimer)
    }
  }

  let latestCloud = 0
  async function refreshCloud() {
    const id = ++latestCloud
    let next: Item[] = []
    let failure = ''
    try {
      next = await services.projects.list(account())
    } catch (error) {
      failure = String(error)
    }
    if (id !== latestCloud) return
    cloud.value = next
    cloudError.value = failure
  }

  async function refresh() {
    await Promise.all([refreshLocal(), refreshCloud()])
  }

  // Stores what an earlier version saved late as projects of their own.
  async function recoverLate() {
    for (const id of late.value) {
      const mark = projectNews.start()
      const entry = await recoverEarlierProject(id)
      if (entry) applyAnswer(entry.id, entry, mark)
      late.value = late.value.filter((other) => other !== id)
    }
  }

  return {
    items,
    wait,
    error,
    late,
    newer,
    refresh,
    recoverLate,
    applyAnswer,
    applyDeletion,
    readAgain,
  }
}
