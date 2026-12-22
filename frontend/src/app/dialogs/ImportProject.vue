<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'

const emit = defineEmits<{ open: [file: File]; browse: [] }>()

function choose(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) emit('open', file)
}
</script>

<template>
  <label
    >Open an .inkproj copy (up to 25 MiB)<input
      type="file"
      accept=".inkproj,.zip"
      @change="choose" /></label
  ><button @click="emit('browse')"><ArrowLeft />Browse library</button>
</template>
