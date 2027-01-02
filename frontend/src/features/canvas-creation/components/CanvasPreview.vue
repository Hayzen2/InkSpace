<script setup lang="ts">
import { computed } from 'vue'
import { ratio } from '../../../shared/canvas-dimensions'
import {
  inspectDraft,
  printSize,
  type CanvasDraft,
} from '../domain/canvas-draft'

const props = defineProps<{ draft: CanvasDraft }>()

const size = computed(() => inspectDraft(props.draft))
const hasSize = computed(() => size.value.width > 0 && size.value.height > 0)

const paper = computed(() => {
  const { width, height } = size.value
  if (!Number.isFinite(width / height) || width < 1 || height < 1) return {}
  return {
    width: Math.min(100, (100 * width) / height) + '%',
    height: Math.min(100, (100 * height) / width) + '%',
    backgroundColor: props.draft.background,
  }
})
</script>

<template>
  <div class="proof">
    <div class="proof-stage">
      <div>
        <i
          v-if="hasSize"
          class="proof-paper"
          :class="{ 'alpha-grid': draft.background === 'transparent' }"
          :style="paper"
        />
      </div>
    </div>
    <div class="proof-details" aria-live="polite">
      <template v-if="hasSize && Number.isFinite(size.count)">
        <strong>{{ size.width }} × {{ size.height }} px</strong>
        <span
          >{{ ratio(size.width, size.height) }} ·
          {{ size.count.toLocaleString('en-US') }}
          pixels</span
        >
        <span
          >{{ size.mib < 0.01 ? '<0.01' : size.mib.toFixed(2) }} MiB /
          layer</span
        >
        <span>{{ printSize(draft) }} at {{ draft.dpi }} DPI</span>
      </template>
      <strong v-else>Check canvas size</strong>
    </div>
  </div>
</template>
