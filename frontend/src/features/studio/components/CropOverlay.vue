<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { shownAngle } from '../../../editor/viewport/view-transform'
import { activeDocument } from '../../../session/studio-session'
import type { CanvasView } from '../composables/use-canvas-view'
import type { Crop } from '../composables/use-crop'
import { UNDO_ENDS } from '../domain/canvas-resize'
import { handlesOf, resizeCursor } from '../domain/crop-frame'

const props = defineProps<{ crop: Crop; view: CanvasView; panning: boolean }>()

const HANDLE = 10
const frameElement = ref<SVGGElement>()

const outline = computed(() =>
  props.crop.corners.value!.map(({ x, y }) => `${x},${y}`).join(' '),
)
const outside = computed(() => {
  const { width, height } = props.view.size.value
  return `M0,0H${width}V${height}H0Z M${outline.value}Z`
})
const handles = computed(() => handlesOf(props.crop.corners.value!))
const angle = computed(() => shownAngle(activeDocument.value!.view))
const name = computed(() => {
  const { x, y, width, height } = props.crop.frame.value!
  return `Crop frame, ${width} × ${height} px, ${x} px from the left, ${y} px from the top`
})

// Which handle a press takes depends on the distance, not on the element under it, so the
// pointer has to show it the same way.
const cursor = ref('')
function hover(event: PointerEvent) {
  if (event.buttons || props.panning) return
  const target = props.crop.targetUnder(event)
  cursor.value = !target
    ? 'default'
    : target === 'move'
      ? 'move'
      : resizeCursor(target, props.view.matrix.value!)
}

const KEYS = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
} as const
function key(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (!(event.key in KEYS)) return
  event.preventDefault()
  props.crop.nudge(KEYS[event.key as keyof typeof KEYS], event.shiftKey)
}

// Arrow keys go on moving the frame after it was dragged.
const takeFocus = () => frameElement.value?.focus({ preventScroll: true })
// After a dialog has given the focus back, and the bars hidden by canvas mode are shown.
onMounted(async () => {
  await nextTick()
  props.view.locate()
  // WebKit ignores the focus until the page is laid out without the dialog.
  frameElement.value?.getBoundingClientRect()
  takeFocus()
})
</script>

<template>
  <svg
    class="crop"
    :style="{ cursor: panning ? undefined : cursor }"
    @pointermove="hover"
    @pointerdown="takeFocus"
    @mousedown.prevent
  >
    <path class="outside" fill-rule="evenodd" :d="outside" />
    <g
      ref="frameElement"
      class="crop-frame"
      tabindex="0"
      role="group"
      :aria-label="name"
      aria-describedby="crop-hint"
      @keydown="key"
    >
      <polygon class="edge" :points="outline" />
      <polygon :points="outline" />
      <rect
        v-for="{ handle, at } in handles"
        :key="handle"
        :x="-HANDLE / 2"
        :y="-HANDLE / 2"
        :width="HANDLE"
        :height="HANDLE"
        :transform="`translate(${at.x} ${at.y}) rotate(${angle})`"
      />
    </g>
  </svg>
  <p id="crop-hint" class="crop-hint">
    Pixels outside the frame are removed. {{ UNDO_ENDS }}
  </p>
</template>
