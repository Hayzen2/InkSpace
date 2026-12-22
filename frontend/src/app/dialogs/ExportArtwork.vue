<script setup lang="ts">
import { documentMeta } from '../../session/studio-session'

const emit = defineEmits<{ png: []; project: [] }>()
</script>

<template>
  <p>
    PNG flattens visible layers
    {{
      documentMeta?.background && documentMeta.background !== '#ffffff'
        ? 'with the canvas background'
        : 'onto white'
    }}. An Inkspace project keeps layers editable.
  </p>
  <button class="primary" @click="emit('png')">Download PNG</button
  ><button @click="emit('project')">Download .inkproj</button>
</template>
