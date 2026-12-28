import { onUnmounted, ref, shallowRef } from 'vue'
import type { Preset } from '../presets/preset-catalog'
import { BLOCKED, createPresetStore } from '../presets/preset-store'
import { readRecent } from '../presets/recent-presets'

export function useSavedPresets() {
  // Null until the first read ends, so the dialog never claims that there are no
  // presets while they are still loading.
  const saved = shallowRef<Preset[] | null>(null)
  const recent = shallowRef(readRecent())
  // About presets as a whole, not about one change.
  const problem = ref('')

  const store = createPresetStore({
    changed: () => void load(),
    blocked: () => (problem.value = BLOCKED),
  })

  async function load() {
    const result = await store.read()
    if (result.saved) saved.value = result.saved
    if (result.problem || problem.value === BLOCKED)
      problem.value = result.problem
  }

  function reloadRecent() {
    recent.value = readRecent()
  }

  void load()
  // Lets a change that is still running finish.
  onUnmounted(() => void store.close())

  return { saved, recent, problem, store, reloadRecent }
}
