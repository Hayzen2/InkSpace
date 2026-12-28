<script setup lang="ts">
import { ref } from 'vue'
import type { DocumentMeta } from '../../../editor/document/document-state'

const props = defineProps<{ meta: DocumentMeta }>()
const emit = defineEmits<{
  submit: [title: string, width: number, height: number]
}>()

const width = ref(props.meta.width)
const height = ref(props.meta.height)
const sizes = {
  Landscape: [1280, 800],
  Square: [1600, 1600],
  Portrait: [1200, 1600],
  HD: [1920, 1080],
}
</script>

<template>
  <form @submit.prevent="emit('submit', meta.title.trim(), width, height)">
    <nav>
      <button
        type="button"
        v-for="([sizeWidth, sizeHeight], name) in sizes"
        :key="name"
        @click="[width, height] = [sizeWidth, sizeHeight]"
        :aria-pressed="width === sizeWidth && height === sizeHeight"
      >
        {{ name }}
      </button>
    </nav>
    <header>
      <label
        >Width (px)<input
          required
          type="number"
          min="1"
          max="4096"
          v-model="width" /></label
      ><label
        >Height (px)<input
          required
          type="number"
          min="1"
          max="4096"
          v-model="height"
      /></label>
    </header>
    <p>
      Creates a new copy anchored at the top left. Smaller dimensions crop
      artwork.
    </p>
    <button class="primary">Resize copy</button>
  </form>
</template>
