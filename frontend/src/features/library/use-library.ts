import { ref } from 'vue'
import { storage } from '../../persistence/project-storage'
import { services, type Item } from '../../services'

export function useLibrary(account: () => string) {
  const items = ref<Item[]>([])
  const loading = ref(true)
  const error = ref('')

  let latest = 0
  async function refresh() {
    const id = ++latest
    const next: Item[] = []
    let failure = ''
    try {
      for (const project of await storage.list())
        next.push({ ...project, source: 'Local' })
      next.push(...(await services.projects.list(account())))
    } catch (e) {
      // Projects read before the failure are still shown.
      failure = String(e)
    }
    if (id !== latest) return
    items.value = next
    error.value = failure
    loading.value = false
  }

  return { items, loading, error, refresh }
}
