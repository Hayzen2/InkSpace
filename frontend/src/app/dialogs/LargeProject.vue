<script setup lang="ts">
import { notice } from '../../session/studio-session'

// Only the document on the canvas can be exported as a picture.
defineProps<{ active: boolean }>()
const emit = defineEmits<{ png: []; recovery: []; close: [] }>()

function downloadRecovery() {
  if (
    confirm(
      'Download a file that this version of Inkspace cannot open again? Your project stays unsaved.',
    )
  )
    emit('recovery')
}
</script>

<template>
  <p>
    Inkspace could not open this project file again, so nothing was downloaded.
    Delete or merge layers, then export again.
  </p>
  <p>
    A recovery file keeps every layer, in case a later version can open it. A
    PNG keeps only the picture.
  </p>
  <p role="alert" v-if="notice">{{ notice }}</p>
  <nav>
    <button class="primary" autofocus @click="emit('close')">
      Back to the document
    </button>
    <button v-if="active" @click="emit('png')">Download PNG</button>
    <button @click="downloadRecovery">Download recovery file</button>
  </nav>
</template>
