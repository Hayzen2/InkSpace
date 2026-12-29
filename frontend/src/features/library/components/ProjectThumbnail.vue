<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Images } from 'lucide-vue-next'
import type { Item } from '../../../services'

const props = defineProps<{ item: Item }>()

// The shape of the frame.
const FRAME = 8 / 5

// The image reported an error, so the placeholder takes its place.
const broken = ref(false)
watch(
  () => props.item.preview,
  () => (broken.value = false),
)
const isLocal = computed(() => props.item.source === 'Local')
// Pictures of opaque canvases are stored as JPEG.
const isTransparent = computed(() =>
  props.item.preview?.startsWith('data:image/png'),
)
const isWide = computed(() => {
  const { width, height } = props.item
  return !!width && !!height && width / height >= FRAME
})
</script>

<template>
  <span v-if="!item.preview || broken" class="placeholder"><Images /></span>
  <!-- Samples fill the frame. The user's own artwork is shown whole. -->
  <img v-else-if="!isLocal" :src="item.preview" alt="" @error="broken = true" />
  <span v-else class="thumbnail">
    <img
      :src="item.preview"
      :class="{ wide: isWide, 'alpha-grid': isTransparent }"
      alt=""
      decoding="async"
      @error="broken = true"
    />
  </span>
</template>
