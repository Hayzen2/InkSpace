<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Circle,
  Link2,
  Unlink2,
} from 'lucide-vue-next'
import type { DocumentMeta } from '../../../editor/document/document-state'
import { unionRect, type Rect, type Size } from '../../../editor/geometry'
import { inspect, printSizeText } from '../../../shared/canvas-dimensions'
import {
  anchoredBounds,
  changeText,
  lockedSize,
  sideChanges,
  type Anchor,
} from '../domain/canvas-resize'
import '../styles/canvas-forms.css'

const props = defineProps<{ meta: DocumentMeta }>()
const emit = defineEmits<{ submit: [bounds: Rect] }>()

const sizes = {
  Landscape: { width: 1280, height: 800 },
  Square: { width: 1600, height: 1600 },
  Portrait: { width: 1200, height: 1600 },
  HD: { width: 1920, height: 1080 },
}
const anchors = [
  { name: 'Top left', icon: ArrowUpLeft },
  { name: 'Top', icon: ArrowUp },
  { name: 'Top right', icon: ArrowUpRight },
  { name: 'Left', icon: ArrowLeft },
  { name: 'Centre', icon: Circle },
  { name: 'Right', icon: ArrowRight },
  { name: 'Bottom left', icon: ArrowDownLeft },
  { name: 'Bottom', icon: ArrowDown },
  { name: 'Bottom right', icon: ArrowDownRight },
]

const canvas = { width: props.meta.width, height: props.meta.height }
// NaN while a field is empty.
const size = ref<Size>({ ...canvas })
// The sides at the moment the lock was turned on.
const ratio = ref<Size | null>(null)
const anchor = ref<Anchor>({ x: 1, y: 1 })

const isPositive = (side: number) => Number.isInteger(side) && side > 0
const canLock = computed(
  () => isPositive(size.value.width) && isPositive(size.value.height),
)
function toggleLock() {
  ratio.value = ratio.value ? null : { ...size.value }
}
function edit(side: 'width' | 'height', event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber
  size.value =
    ratio.value && isPositive(value)
      ? lockedSize(ratio.value, side, value)
      : { ...size.value, [side]: value }
}
function choose(next: Size) {
  size.value = { ...next }
  if (ratio.value) ratio.value = { ...next }
}

const inspection = computed(() =>
  inspect({ ...size.value, unit: 'px', dpi: 96 }),
)
const problem = (side: 'width' | 'height') =>
  inspection.value.field === side
    ? { 'aria-invalid': true, 'aria-describedby': 'canvas-change' }
    : {}
const bounds = computed(() =>
  inspection.value.error
    ? null
    : anchoredBounds(canvas, size.value, anchor.value),
)
const unchanged = computed(
  () =>
    size.value.width === canvas.width && size.value.height === canvas.height,
)
const now = { x: 0, y: 0, ...canvas }
const both = computed(() => unionRect(bounds.value, now))

// Arrow keys go through the rows and columns as they are seen.
const fields = ref<HTMLInputElement[]>([])
const STEPS: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
function moveAnchor(event: KeyboardEvent) {
  const step = STEPS[event.key]
  if (!step) return
  event.preventDefault()
  const within = (place: number) => Math.min(2, Math.max(0, place)) as 0 | 1 | 2
  const x = within(anchor.value.x + step[0])
  const y = within(anchor.value.y + step[1])
  anchor.value = { x, y }
  fields.value[y * 3 + x].focus()
}
const placeOf = (index: number) =>
  ({ x: index % 3, y: Math.floor(index / 3) }) as Anchor
const isChosen = (index: number) =>
  anchor.value.y * 3 + anchor.value.x === index

function submit() {
  if (bounds.value && !unchanged.value) emit('submit', bounds.value)
}
</script>

<template>
  <form class="canvas-form" novalidate @submit.prevent="submit">
    <nav aria-label="Sizes">
      <button
        type="button"
        v-for="(preset, name) in sizes"
        :key="name"
        :aria-pressed="
          size.width === preset.width && size.height === preset.height
        "
        @click="choose(preset)"
      >
        {{ name }}
      </button>
    </nav>
    <div class="pair">
      <label
        >Width (px)<input
          type="number"
          min="1"
          :value="size.width"
          v-bind="problem('width')"
          @input="edit('width', $event)" /></label
      ><button
        type="button"
        title="Lock aspect ratio"
        :aria-pressed="!!ratio"
        :disabled="!ratio && !canLock"
        @click="toggleLock"
      >
        <Link2 v-if="ratio" /><Unlink2 v-else /></button
      ><label
        >Height (px)<input
          type="number"
          min="1"
          :value="size.height"
          v-bind="problem('height')"
          @input="edit('height', $event)"
      /></label>
    </div>
    <div class="place">
      <fieldset class="anchors" @keydown="moveAnchor">
        <legend>Keep artwork at</legend>
        <div>
          <label v-for="({ name, icon }, i) in anchors" :key="name"
            ><input
              ref="fields"
              type="radio"
              name="anchor"
              :aria-label="name"
              :checked="isChosen(i)"
              @change="anchor = placeOf(i)" /><component
              :is="icon"
              aria-hidden="true"
          /></label>
        </div>
      </fieldset>
      <svg
        class="canvas-overlap"
        aria-hidden="true"
        :viewBox="`${both.x} ${both.y} ${both.width} ${both.height}`"
      >
        <rect class="now" v-bind="now" />
        <rect v-if="bounds" class="next" v-bind="bounds" />
      </svg>
    </div>
    <p
      id="canvas-change"
      class="change"
      :class="{ problem: inspection.error }"
      aria-live="polite"
    >
      <template v-if="bounds"
        >{{ changeText(sideChanges(canvas, bounds)) }} Artwork is never
        stretched. Print size at {{ meta.dpi }} DPI:
        {{ printSizeText(size, meta.dpi) }}.</template
      ><template v-else>{{ inspection.error }}</template>
    </p>
    <button class="primary" :disabled="!bounds || unchanged">
      Resize canvas
    </button>
  </form>
</template>
