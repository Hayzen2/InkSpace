<script setup lang="ts">
import { ref } from 'vue'
import type { DocumentMeta } from '../../editor/document/document-state'
const props = defineProps<{ doc?: DocumentMeta }>()
defineEmits<{ submit: [title: string, w: number, h: number] }>()
const title = ref(props.doc?.title || 'Untitled illustration'),
  w = ref(props.doc?.width || 1280),
  h = ref(props.doc?.height || 800)
const presets = {
  Landscape: [1280, 800],
  Square: [1600, 1600],
  Portrait: [1200, 1600],
  HD: [1920, 1080],
}
</script>
<template>
  <form @submit.prevent="$emit('submit', title.trim(), w, h)">
    <label v-if="!doc"
      >Project name<input
        required
        maxlength="100"
        pattern=".*\S.*"
        v-model="title"
    /></label>
    <nav>
      <button
        type="button"
        v-for="(size, key) in presets"
        :key="key"
        @click="
          () => {
            w = size[0]
            h = size[1]
          }
        "
        :aria-pressed="w === size[0] && h === size[1]"
      >
        {{ key }}
      </button>
    </nav>
    <header>
      <label
        >Width (px)<input
          required
          type="number"
          min="1"
          max="4096"
          v-model="w" /></label
      ><label
        >Height (px)<input
          required
          type="number"
          min="1"
          max="4096"
          v-model="h"
      /></label>
    </header>
    <p>
      {{
        doc
          ? 'Creates a new copy anchored at the top left. Smaller dimensions crop artwork.'
          : 'Up to 4096 px per side. Autosave uses this browser.'
      }}
    </p>
    <button class="primary">{{ doc ? 'Resize copy' : 'Create canvas' }}</button>
  </form>
</template>
