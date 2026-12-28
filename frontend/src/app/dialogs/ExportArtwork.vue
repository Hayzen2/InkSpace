<script setup lang="ts">
import type { DocumentMeta } from '../../editor/document/document-state'

defineProps<{ meta: DocumentMeta }>()
const emit = defineEmits<{ png: []; project: [] }>()
</script>

<template>
  <p>
    PNG flattens visible layers
    {{
      meta.background && meta.background !== '#ffffff'
        ? 'with the canvas background'
        : 'onto white'
    }}. An Inkspace project keeps layers editable.
  </p>
  <button class="primary" @click="emit('png')">Download PNG</button
  ><button @click="emit('project')">Download .inkproj</button>
</template>
