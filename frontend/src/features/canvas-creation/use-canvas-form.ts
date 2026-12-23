import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue'
import { resolutions, type Unit } from './canvas-dimensions'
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
} from './canvas-draft'
import type { Preset } from './presets/preset-catalog'

export type BackgroundMode = 'White' | 'Transparent' | 'Custom'
const WHITE = '#ffffff'

// Everything entered in the form, to show it again later.
export interface CanvasFormState {
  draft: CanvasDraft
  text: { width: string; height: string; dpi: string }
  customDpi: boolean
  backgroundMode: BackgroundMode
  customColor: string
}

// The size, resolution and background fields of the New canvas dialog.
export function useCanvasForm(initial: Preset, kept?: CanvasFormState) {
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

  function state(): CanvasFormState {
    return {
      draft: draft.value,
      text: { ...text },
      customDpi: customDpi.value,
      backgroundMode: backgroundMode.value,
      customColor: customColor.value,
    }
  }

  applyPreset(initial)
  if (kept) {
    customColor.value = kept.customColor
    backgroundMode.value = kept.backgroundMode
    customDpi.value = kept.customDpi
    draft.value = kept.draft
    Object.assign(text, kept.text)
  }

  return {
    draft,
    size,
    text,
    customDpi,
    dpiInput,
    backgroundMode,
    customColor,
    state,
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
