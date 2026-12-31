<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { sizeText } from '../../../shared/canvas-dimensions'
import type { Preset } from '../presets/preset-catalog'
import { MAX_NAME, cleanName, nameTaken } from '../presets/preset-validation'

const props = defineProps<{
  operation: 'Save' | 'Rename' | 'Delete'
  // The preset to change. Empty when saving new settings, or when another tab
  // has deleted the preset.
  target: Preset | undefined
  saved: Preset[]
  pending: boolean
  // Why the last change was not made.
  problem: string
}>()
const emit = defineEmits<{
  close: []
  confirm: [name: string]
  update: []
}>()

const dialog = ref<HTMLDialogElement>()
const nameInput = ref<HTMLInputElement>()
const name = ref(props.operation === 'Save' ? '' : (props.target?.name ?? ''))

const nameError = computed(() => {
  if (props.operation === 'Delete') return ''
  const except = props.operation === 'Rename' ? props.target?.id : undefined
  return nameTaken(props.saved, name.value, except)
    ? 'This name is already in use.'
    : ''
})
const ready = computed(() => {
  if (props.operation !== 'Save' && !props.target) return false
  if (props.operation === 'Delete') return true
  return !!cleanName(name.value) && !nameError.value
})

function confirm() {
  if (ready.value && !props.pending) emit('confirm', cleanName(name.value))
}

onMounted(() => {
  dialog.value?.showModal()
  nameInput.value?.focus()
})
// Closing before removal lets the browser return focus to the opening button.
defineExpose({ close: () => dialog.value?.close() })
</script>

<template>
  <dialog
    ref="dialog"
    aria-labelledby="preset-action"
    @cancel.prevent="emit('close')"
  >
    <form @submit.prevent="confirm">
      <h3 id="preset-action">{{ operation }} preset</h3>
      <p v-if="operation === 'Delete'">
        Delete “{{ target?.name ?? name }}” from this browser?
      </p>
      <div v-if="target" class="preset-now">
        <button
          v-if="operation === 'Save'"
          type="button"
          :disabled="pending"
          @click="emit('update')"
        >
          Update “{{ target.name }}”
        </button>
        <p>
          <template v-if="operation === 'Rename'"
            >“{{ target.name }}” · </template
          ><template v-else-if="operation === 'Save'">Saved as </template
          >{{ sizeText(target) }} · {{ target.dpi }} DPI
        </p>
      </div>
      <label v-if="operation !== 'Delete'"
        >Preset name<input
          required
          :maxlength="MAX_NAME"
          ref="nameInput"
          v-model="name"
      /></label>
      <p role="alert" v-if="nameError || problem" class="problem">
        {{ nameError || problem }}
      </p>
      <footer>
        <button type="button" @click="emit('close')">Cancel</button
        ><button class="primary" :disabled="pending || !ready">
          {{ operation === 'Save' && target ? 'Save as new' : operation }}
        </button>
      </footer>
    </form>
  </dialog>
</template>
