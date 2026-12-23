<script setup lang="ts">
import { computed } from 'vue'
import type { LeaveChoice, LeaveSituation } from '../../session/leave-document'
import { RESULT_UNKNOWN } from '../../session/storage-answer'
import { notice } from '../../session/studio-session'

const props = defineProps<{
  situation: Exclude<LeaveSituation, { kind: 'refused' }>
}>()
const emit = defineEmits<{ choose: [choice: LeaveChoice]; export: [] }>()

const reason = computed(() => {
  switch (props.situation.kind) {
    case 'failed':
      return props.situation.reason
    case 'damaged':
      return 'A layer may be damaged, so your last changes are not saved.'
    default:
      return RESULT_UNKNOWN
  }
})
</script>

<template>
  <p role="alert">{{ reason }}</p>
  <p>If you leave now, your last changes may be lost.</p>
  <p role="status" v-if="notice && notice !== reason">{{ notice }}</p>
  <nav>
    <button class="primary" autofocus @click="emit('choose', 'stay')">
      Keep drawing
    </button>
    <button
      v-if="situation.kind !== 'damaged'"
      @click="emit('choose', 'retry')"
    >
      {{ situation.kind === 'failed' ? 'Try again' : 'Keep waiting' }}
    </button>
    <button @click="emit('export')">Download project</button>
    <button @click="emit('choose', 'leave')">Leave without saving</button>
  </nav>
</template>
