<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LeaveChoice } from '../../session/leave-document'
import type { CopyOutcome } from '../../session/save-as-copy'
import { answerInTime } from '../../session/storage-answer'
import {
  binding,
  busy,
  mayBeDamaged,
  notice,
  notify,
} from '../../session/studio-session'

const props = defineProps<{
  // Whether the user is leaving the document, rather than only looking at the conflict.
  leaving: boolean
  copy(): Promise<CopyOutcome>
}>()
const emit = defineEmits<{
  choose: [choice: LeaveChoice]
  export: []
  openOther: []
}>()

// The notice that led here says the same.
notice.value = ''

// A stored copy gives the document another binding, which has no conflict.
const refused = binding.value
const other = computed(() => refused?.current)
const failure = ref('')
const copying = ref(false)

let finished = false
function finish(outcome: CopyOutcome) {
  // Repeated attempts share one copy and end together.
  if (finished || outcome === 'damaged') return
  finished = true
  if (outcome === 'copied') notify('Saved as a copy.')
  emit('choose', 'retry')
}
async function saveCopy() {
  failure.value = ''
  copying.value = true
  const copy = props.copy()
  try {
    finish(await answerInTime(copy, () => void copy.then(finish, () => {})))
  } catch (error) {
    failure.value = (error as Error).message
  } finally {
    copying.value = false
  }
}
function openOther() {
  if (confirm('Open the other version? Your changes here will be lost.'))
    emit('openOther')
}
</script>

<template>
  <p v-if="other">
    Another tab saved “{{ other.title }}” on
    {{ new Date(other.updatedAt).toLocaleString() }}. Your changes here are not
    saved, and that version is untouched.
  </p>
  <p v-else>
    Another tab deleted this project. What you see here is no longer saved.
  </p>
  <p v-if="mayBeDamaged">
    A layer may also be damaged, so this document cannot be saved as a copy. You
    can still download it.
  </p>
  <p role="alert" v-if="failure">{{ failure }}</p>
  <p role="status" v-if="notice && notice !== failure">{{ notice }}</p>
  <nav>
    <button
      v-if="!mayBeDamaged"
      class="primary"
      autofocus
      :disabled="copying"
      @click="saveCopy"
    >
      {{ copying ? 'Saving…' : 'Save as a copy' }}
    </button>
    <button :autofocus="mayBeDamaged" @click="emit('choose', 'stay')">
      Keep drawing
    </button>
    <button @click="emit('export')">Download project</button>
    <button
      v-if="other && !leaving"
      :disabled="copying || busy"
      @click="openOther"
    >
      Open the other version
    </button>
    <button v-if="leaving" :disabled="copying" @click="emit('choose', 'leave')">
      Leave without saving
    </button>
  </nav>
</template>
