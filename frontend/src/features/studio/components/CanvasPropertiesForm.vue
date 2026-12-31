<script setup lang="ts">
import { computed, ref } from 'vue'
import type { DocumentMeta } from '../../../editor/document/document-state'
import type { Properties } from '../../../editor/engine/edit-history'
import BackgroundField from '../../../shared/BackgroundField.vue'
import {
  backgroundOf,
  FIRST_COLOR,
  modeOf,
} from '../../../shared/canvas-background'
import {
  dpiError,
  printSizeText,
  resolutions,
} from '../../../shared/canvas-dimensions'
import ResolutionField from '../../../shared/ResolutionField.vue'
import '../styles/canvas-forms.css'

const props = defineProps<{ meta: DocumentMeta }>()
const emit = defineEmits<{ submit: [change: Properties] }>()

const dpi = ref(props.meta.dpi)
const dpiText = ref(String(props.meta.dpi))
const customDpi = ref(!resolutions.includes(props.meta.dpi))
const mode = ref(modeOf(props.meta.background))
const color = ref(mode.value === 'Custom' ? props.meta.background : FIRST_COLOR)

const change = computed(() => {
  const background = backgroundOf(mode.value, color.value)
  const next: Properties = {}
  if (dpi.value !== props.meta.dpi) next.dpi = dpi.value
  if (background.toLowerCase() !== props.meta.background.toLowerCase())
    next.background = background
  return next
})
// A file can hold a value that this field does not accept. It may stay as it is.
const error = computed(() => ('dpi' in change.value ? dpiError(dpi.value) : ''))
const unchanged = computed(() => !Object.keys(change.value).length)

function submit() {
  if (!error.value && !unchanged.value) emit('submit', change.value)
}
</script>

<template>
  <form class="canvas-form" novalidate @submit.prevent="submit">
    <dl>
      <dt>Pixels</dt>
      <dd>
        {{ meta.width }} × {{ meta.height }} px <small>Not changed here</small>
      </dd>
      <dt>Print size</dt>
      <dd aria-live="polite">{{ printSizeText(meta, dpi) }}</dd>
    </dl>
    <div class="pair">
      <ResolutionField
        v-model:text="dpiText"
        v-model:custom="customDpi"
        :problem="
          error
            ? { 'aria-invalid': true, 'aria-describedby': 'dpi-problem' }
            : {}
        "
        @change="dpi = $event"
      />
    </div>
    <p id="dpi-problem" class="note" :class="{ problem: error }">
      {{ error || 'DPI changes the print size. The pixels stay the same.' }}
    </p>
    <BackgroundField v-model:mode="mode" v-model:color="color" />
    <button class="primary" :disabled="!!error || unchanged">Apply</button>
  </form>
</template>
