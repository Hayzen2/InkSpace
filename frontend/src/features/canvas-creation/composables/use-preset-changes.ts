import { computed, ref, shallowRef, type Ref } from 'vue'
import { draftSettings } from '../domain/canvas-draft'
import type { Preset } from '../presets/preset-catalog'
import type { ChangeResult } from '../presets/preset-store'
import { removeRecent, renameRecent } from '../presets/recent-presets'
import type { useCanvasForm } from './use-canvas-form'
import type { useSavedPresets } from './use-saved-presets'

type PresetOperation = 'Save' | 'Rename' | 'Delete'

// Saving, renaming and deleting presets: the open question, and what the answer of the
// store means for it and for the form.
export function usePresetChanges(
  {
    saved,
    problem: presetProblem,
    store,
    reloadRecent,
  }: ReturnType<typeof useSavedPresets>,
  {
    draft,
    setBase,
  }: Pick<ReturnType<typeof useCanvasForm>, 'draft' | 'setBase'>,
  edited: Readonly<Ref<boolean>>,
  // Called when a change is stored and its question is closed.
  stored: () => Promise<void>,
) {
  const base = computed(() => draft.value.base)
  const operation = ref<PresetOperation | ''>('')
  const target = shallowRef<Preset>()
  const changeDialog = ref<{ close(): void }>()
  const refusal = ref('')
  const pending = ref(false)

  function startChange(kind: PresetOperation, preset?: Preset) {
    operation.value = kind
    target.value = preset
    refusal.value = ''
  }
  function startSaving() {
    const from = base.value
    const own = edited.value && saved.value?.some((p) => p.id === from?.id)
    startChange('Save', own ? from! : undefined)
  }
  function closeChangeDialog() {
    changeDialog.value?.close()
    operation.value = ''
  }

  // Shows a change only once it is stored.
  async function applyChange(
    request: Promise<ChangeResult>,
    updateRecent: () => boolean = () => true,
  ) {
    const asked = operation.value
    const seen = target.value
    pending.value = true
    const result = await request
    pending.value = false
    if (result.saved) saved.value = result.saved
    const inUse = !!seen && base.value?.id === seen.id
    if (!result.ok) {
      if (operation.value === asked) refusal.value = result.message
      else presetProblem.value = result.message
      // Show the preset as it is now, so the change can be repeated knowingly.
      const now = result.saved?.find((p) => p.id === seen?.id)
      if (result.reason === 'missing') {
        target.value = undefined
        if (inUse) setBase(null)
      } else if (now) {
        target.value = now
        if (inUse && asked === 'Save') setBase(now)
      }
      return
    }
    if (asked === 'Save') setBase(result.preset)
    else if (inUse)
      // Only the name: the settings may have changed in another tab.
      setBase(
        result.preset ? { ...base.value!, name: result.preset.name } : null,
      )
    presetProblem.value = updateRecent()
      ? ''
      : `Preset ${asked === 'Delete' ? 'deleted' : 'saved'}. The recent list could not be updated.`
    reloadRecent()
    if (operation.value !== asked) return
    closeChangeDialog()
    await stored()
  }
  function confirmChange(name: string) {
    const seen = target.value
    if (operation.value === 'Save') {
      const presetCategory = base.value?.category ?? 'Custom'
      void applyChange(
        store.add(name, draftSettings(draft.value), presetCategory),
      )
    } else if (seen && operation.value === 'Rename')
      void applyChange(store.rename(seen, name), () =>
        renameRecent(seen.id, name),
      )
    else if (seen)
      void applyChange(store.remove(seen), () => removeRecent(seen.id))
  }
  function updateTarget() {
    if (target.value && !pending.value)
      void applyChange(store.update(target.value, draftSettings(draft.value)))
  }

  return {
    operation,
    target,
    changeDialog,
    refusal,
    pending,
    startChange,
    startSaving,
    closeChangeDialog,
    confirmChange,
    updateTarget,
  }
}
