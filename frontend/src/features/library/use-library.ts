import { computed, nextTick, ref, watch } from 'vue'
import {
  findEarlierProjects,
  moveEarlierProject,
  readEarlierProject,
  recoverEarlierProject,
} from '../../persistence/earlier-projects'
import {
  markStartup,
  restartStartupMarks,
} from '../../persistence/library-startup-marks'
import {
  isNewerDatabase,
  onDatabaseBlocked,
} from '../../persistence/project-database'
import { storage, type ProjectEntry } from '../../persistence/project-storage'
import { services, type Item } from '../../services'
import { lastStored } from '../../session/studio-session'

const SLOW_STORAGE_MS = 4000

// Why the projects are not shown yet.
export type LibraryWait = 'opening' | 'slow' | 'blocked'

export function useLibrary(account: () => string) {
  const stored = ref<ProjectEntry[]>([])
  // Projects of an earlier version that could not be moved. They are still listed.
  const stuck = ref<Item[]>([])
  const cloud = ref<Item[]>([])
  const storageError = ref('')
  const cloudError = ref('')
  // Projects that a tab with an earlier version saved after they were moved.
  const late = ref<string[]>([])
  const newer = ref(false)
  // Whether every local project is known. Until then the library is never called empty.
  const complete = ref(false)
  const blocked = ref(false)
  const slow = ref(false)

  const items = computed<Item[]>(() => [
    ...stored.value.map((entry) => ({ ...entry, source: 'Local' as const })),
    ...stuck.value,
    ...cloud.value,
  ])
  const wait = computed<LibraryWait | null>(() => {
    if (complete.value || storageError.value) return null
    return blocked.value ? 'blocked' : slow.value ? 'slow' : 'opening'
  })
  const error = computed(() => storageError.value || cloudError.value)

  onDatabaseBlocked(() => (blocked.value = true))

  // Projects stored while a list is being read, which that list may lack.
  let storedMeanwhile = new Map<string, ProjectEntry>()
  function showStored(entry: ProjectEntry) {
    storedMeanwhile.set(entry.id, entry)
    stored.value = [
      entry,
      ...stored.value.filter((other) => other.id !== entry.id),
    ].sort((a, b) => b.updatedAt - a.updatedAt)
  }
  watch(lastStored, (entry) => entry && showStored(entry))

  // One project at a time, so a large library does not need room for a second copy.
  // Resolves to true when another tab moved some of them, which are not shown here yet.
  async function moveEarlierProjects() {
    const found = await findEarlierProjects()
    const unmoved: Item[] = []
    let movedElsewhere = false
    for (const id of found.waiting) {
      try {
        const entry = await moveEarlierProject(id)
        if (entry) showStored(entry)
        else movedElsewhere = true
      } catch (error) {
        console.warn('Inkspace could not move a project.', error)
        const earlier = await readEarlierProject(id)
        if (earlier) unmoved.push({ ...earlier.entry, source: 'Local' })
      }
    }
    stuck.value = unmoved
    late.value = found.late
    return movedElsewhere
  }
  let moving: Promise<boolean> | null = null

  let latest = 0
  // Resolves to false when a newer refresh took over.
  async function showList(id: number) {
    storedMeanwhile = new Map()
    const entries = await storage.list()
    if (id !== latest) return false
    stored.value = entries
    for (const entry of storedMeanwhile.values()) showStored(entry)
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
      if (await moving) await showList(id)
      if (id !== latest) return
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
      const entry = await recoverEarlierProject(id)
      if (entry) showStored(entry)
      late.value = late.value.filter((other) => other !== id)
    }
  }

  return { items, wait, error, late, newer, refresh, recoverLate }
}
