import { ref, watch } from 'vue'
export function preference<T>(key: string, initial: T) {
  let value = initial
  try {
    value = JSON.parse(localStorage.getItem(key) ?? 'null') ?? initial
  } catch {}
  const state = ref(value)
  watch(
    state,
    (v) => {
      try {
        localStorage.setItem(key, JSON.stringify(v))
      } catch {}
    },
    { deep: true },
  )
  return state
}
export const theme = ref(document.documentElement.dataset.theme || 'system')
watch(theme, (t) => {
  document.documentElement.dataset.theme = t
  try {
    localStorage.setItem('ink-theme', t)
  } catch {}
})
export const themes = ['system', 'light', 'dark']
export const palm = preference('pen-only', false)
export const auto = preference('autosave', true)
export const side = preference('inspector-width', 284)
export const left = preference('left-panel', false)
