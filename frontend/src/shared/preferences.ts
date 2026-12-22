import { ref, watch } from 'vue'

// A setting kept in local storage. It still works, for this visit only, when
// storage is not available.
export function preference<T>(key: string, initial: T) {
  let value = initial
  try {
    value = JSON.parse(localStorage.getItem(key) ?? 'null') ?? initial
  } catch {}
  const state = ref(value)
  watch(
    state,
    (value) => {
      try {
        localStorage.setItem(key, JSON.stringify(value))
      } catch {}
    },
    { deep: true },
  )
  return state
}

export const themes = ['system', 'light', 'dark']
// index.html applies the stored theme before the first paint. It reads plain
// text, so the theme is not stored as JSON like the other settings.
export const theme = ref(document.documentElement.dataset.theme || 'system')
watch(theme, (theme) => {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem('ink-theme', theme)
  } catch {}
})

export const penOnly = preference('pen-only', false)
export const autosaveEnabled = preference('autosave', true)
export const inspectorWidth = preference('inspector-width', 284)
export const inspectorOnLeft = preference('left-panel', false)
