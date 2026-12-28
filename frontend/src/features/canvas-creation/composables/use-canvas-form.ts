import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue'
import { resolutions, type Unit } from '../domain/canvas-dimensions'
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

export type BackgroundMode = 'White' | 'Transparent' | 'Custom'
const WHITE = '#ffffff'

// The size, resolution and background fields of the New canvas dialog.
export function useCanvasForm(initial: Preset) {
  const draft = shallowRef(fromPreset(initial))
  const size = computed(() => inspectDraft(draft.value))
  // The text of a field stays as typed. Writing the parsed number back would
  // turn "1.0" into "1" before the user reaches "1.05".
  const text = reactive({ width: '', height: '', dpi: '' })
  const customDpi = ref(false)
  const dpiInput = ref<HTMLInputElement>()

  const backgroundMode = ref<BackgroundMode>('White')
  const customColor = ref('#f7f4ee')
  const background = computed(() => {
    if (backgroundMode.value === 'White') return WHITE
    if (backgroundMode.value === 'Transparent') return 'transparent'
    return customColor.value
  })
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
    if (preset.background === 'transparent')
      backgroundMode.value = 'Transparent'
    else if (preset.background.toLowerCase() === WHITE)
      backgroundMode.value = 'White'
    else {
      customColor.value = preset.background
      backgroundMode.value = 'Custom'
    }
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
  function editDpi(event: Event) {
    const input = event.target as HTMLInputElement
    text.dpi = input.value
    update(setDpi(draft.value, input.valueAsNumber))
  }
  function chooseResolution(value: string) {
    customDpi.value = value === 'custom'
    if (customDpi.value) {
      void nextTick(() => dpiInput.value?.select())
      return
    }
    text.dpi = value
    update(setDpi(draft.value, Number(value)))
  }

  applyPreset(initial)

  return {
    draft,
    size,
    text,
    customDpi,
    dpiInput,
    backgroundMode,
    customColor,
    showSide,
    editSide,
    editDpi,
    chooseResolution,
    applyPreset,
    setBase,
    chooseUnit: (unit: Unit) => update(setUnit(draft.value, unit)),
    toggleRatioLock: () => (draft.value = toggleLock(draft.value)),
    turn: (to: 'portrait' | 'landscape') => update(orient(draft.value, to)),
    swap: () => update(swapSides(draft.value)),
  }
}
