<script setup lang="ts">
import { Check, Link2, Unlink2, X } from 'lucide-vue-next'
import type { Rect } from '../../../editor/geometry'
import type { Crop } from '../composables/use-crop'

const props = defineProps<{ crop: Crop; disabled: boolean }>()

const fields = [
  { side: 'x', name: 'Left', letter: 'X' },
  { side: 'y', name: 'Top', letter: 'Y' },
  { side: 'width', name: 'Width', letter: 'W' },
  { side: 'height', name: 'Height', letter: 'H' },
] as const

const edit = (side: keyof Rect, event: Event) =>
  props.crop.type(side, (event.target as HTMLInputElement).valueAsNumber)
// An empty field, or a value that left the frame as it was, still shows the typed text.
function showFrame(side: keyof Rect, event: Event) {
  const frame = props.crop.frame.value
  // Cancelling removes the fields, and some browsers report a change even then.
  if (frame) (event.target as HTMLInputElement).value = String(frame[side])
}
</script>

<template>
  <form
    class="context crop-bar"
    aria-label="Crop canvas"
    novalidate
    @submit.prevent="crop.confirm"
  >
    <label v-for="{ side, name, letter } in fields" :key="side"
      ><span class="desktop">{{ name }}</span
      ><span class="mobile" aria-hidden="true">{{ letter }}</span
      ><input
        type="number"
        inputmode="numeric"
        :aria-label="name"
        :value="crop.frame.value![side]"
        @input="edit(side, $event)"
        @change="showFrame(side, $event)"
    /></label>
    <button
      type="button"
      title="Lock aspect ratio"
      :aria-pressed="crop.locked.value"
      @click="crop.toggleLock"
    >
      <Link2 v-if="crop.locked.value" /><Unlink2 v-else />
    </button>
    <button
      type="button"
      class="end"
      title="Cancel cropping"
      @click="crop.cancel"
    >
      <X /><span class="desktop">Cancel</span></button
    ><button
      class="primary"
      title="Crop"
      :disabled="disabled || crop.isWhole.value"
    >
      <Check /><span class="desktop">Crop</span>
    </button>
  </form>
</template>
