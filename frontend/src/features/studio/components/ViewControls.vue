<script setup lang="ts">
import { computed } from 'vue'
import {
  FlipHorizontal2,
  FlipVertical2,
  RotateCcw,
  RotateCw,
  Scan,
} from 'lucide-vue-next'
import { ROTATION_STEP, type CanvasView } from '../composables/use-canvas-view'

const props = defineProps<{ view: CanvasView; disabled: boolean }>()

const state = computed(() => props.view.state.value)
const angle = computed(() => props.view.angle.value)

function typeAngle(event: Event) {
  const input = event.target as HTMLInputElement
  if (Number.isFinite(input.valueAsNumber))
    props.view.setAngle(input.valueAsNumber)
  // The angle can end up as it was, and Vue then leaves the typed text in place.
  input.value = String(angle.value)
}
</script>

<template>
  <nav class="view-controls" aria-label="View">
    <div>
      <button title="Fit canvas" :disabled="disabled" @click="view.fit">
        <Scan /></button
      ><button
        title="Actual size"
        :disabled="disabled"
        @click="view.actualSize"
      >
        <span aria-hidden="true">1:1</span></button
      ><button
        title="Rotate left"
        :disabled="disabled"
        @click="view.turn(-ROTATION_STEP)"
      >
        <RotateCcw /></button
      ><span class="angle"
        ><input
          type="number"
          aria-label="Angle"
          :value="angle"
          :disabled="disabled"
          @change="typeAngle"
        /><span aria-hidden="true">°</span></span
      ><button
        title="Rotate right"
        :disabled="disabled"
        @click="view.turn(ROTATION_STEP)"
      >
        <RotateCw />
      </button>
    </div>
    <div>
      <button
        title="Mirror horizontally"
        :aria-pressed="!!state?.mirrorX"
        :disabled="disabled"
        @click="view.mirror('x')"
      >
        <FlipHorizontal2 /></button
      ><button
        title="Mirror vertically"
        :aria-pressed="!!state?.mirrorY"
        :disabled="disabled"
        @click="view.mirror('y')"
      >
        <FlipVertical2 /></button
      ><button class="end" :disabled="disabled" @click="view.reset">
        Reset view
      </button>
    </div>
  </nav>
</template>
