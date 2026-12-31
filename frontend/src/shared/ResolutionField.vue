<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { resolutions } from './canvas-dimensions'
import Dropdown from './Dropdown.vue'

const CUSTOM = 'custom'
const options = [...resolutions.map(String), CUSTOM]
const labels = Object.fromEntries(
  options.map((option) => [
    option,
    option === CUSTOM ? 'Custom' : option + ' DPI',
  ]),
)

// As typed. Writing the parsed number back would turn "72.0" into "72" before the user
// reaches "72.05".
const text = defineModel<string>('text', { required: true })
const custom = defineModel<boolean>('custom', { required: true })
// Attributes that link the field to a message about it.
defineProps<{ problem?: Record<string, unknown> }>()
const emit = defineEmits<{ change: [dpi: number] }>()

const field = ref<HTMLInputElement>()

function choose(option: string) {
  const isCustom = option === CUSTOM
  custom.value = isCustom
  if (isCustom) return void nextTick(() => field.value?.select())
  text.value = option
  emit('change', Number(option))
}
function edit(event: Event) {
  const input = event.target as HTMLInputElement
  text.value = input.value
  emit('change', input.valueAsNumber)
}
</script>

<template>
  <label
    >Resolution<Dropdown
      label="Resolution"
      :model-value="custom ? CUSTOM : text"
      :options="options"
      :labels="labels"
      @update:model-value="choose"
  /></label>
  <label v-if="custom"
    >DPI<input
      ref="field"
      type="number"
      step="any"
      min="0"
      :value="text"
      aria-label="Custom DPI"
      v-bind="problem"
      @input="edit"
  /></label>
</template>
