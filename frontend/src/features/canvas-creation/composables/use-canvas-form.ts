import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { resolutions, type Unit } from '../../../shared/canvas-dimensions'
import {
  fromPreset,
  inspectDraft,
  orient,
  setDpi,
  setSide,
  setUnit,
  shownText,
  swapSides,
  toggleLock,
  type Axis,
  type CanvasDraft,
} from '../domain/canvas-draft'
import type { Preset } from '../presets/preset-catalog'
import {
  backgroundOf,
  FIRST_COLOR,
  modeOf,
  type BackgroundMode,
} from '../../../shared/canvas-background'

// The size, resolution and background fields of the New canvas dialog.
export function useCanvasForm(initial: Preset) {
  const draft = shallowRef(fromPreset(initial))
  const size = computed(() => inspectDraft(draft.value))
  // The text of a field stays as typed. Writing the parsed number back would
  // turn "1.0" into "1" before the user reaches "1.05".
  const text = reactive({ width: '', height: '', dpi: '' })
  const customDpi = ref(false)

  const backgroundMode = ref<BackgroundMode>('White')
  const customColor = ref(FIRST_COLOR)
  const background = computed(() =>
    backgroundOf(backgroundMode.value, customColor.value),
  )
  watch(
    background,
    (background) => (draft.value = { ...draft.value, background }),
    { flush: 'sync' },
  )

  function showSide(axis: Axis) {
    text[axis] = shownText(draft.value, axis)
  }
  function update(next: CanvasDraft) {
    draft.value = next
    showSide('width')
    showSide('height')
  }

  function applyPreset(preset: Preset) {
    update(fromPreset(preset))
    text.dpi = String(preset.dpi)
    customDpi.value = !resolutions.includes(preset.dpi)
    const mode = modeOf(preset.background)
    if (mode === 'Custom') customColor.value = preset.background
    backgroundMode.value = mode
  }
  function setBase(base: Preset | null) {
    draft.value = { ...draft.value, base }
  }

  function editSide(axis: Axis, event: Event) {
    const input = event.target as HTMLInputElement
    text[axis] = input.value
    draft.value = setSide(draft.value, axis, input.valueAsNumber)
    showSide(axis === 'width' ? 'height' : 'width')
  }

  applyPreset(initial)

  return {
    draft,
    size,
    text,
    customDpi,
    backgroundMode,
    customColor,
    showSide,
    editSide,
    applyPreset,
    setBase,
    chooseDpi: (dpi: number) => update(setDpi(draft.value, dpi)),
    chooseUnit: (unit: Unit) => update(setUnit(draft.value, unit)),
    toggleRatioLock: () => (draft.value = toggleLock(draft.value)),
    turn: (to: 'portrait' | 'landscape') => update(orient(draft.value, to)),
    swap: () => update(swapSides(draft.value)),
  }
}
