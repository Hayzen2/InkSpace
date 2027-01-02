<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Point, Size } from '../../../editor/geometry'
import {
  centreOn,
  mapPoint,
  visibleCorners,
} from '../../../editor/viewport/view-transform'
import type { CanvasView } from '../composables/use-canvas-view'
import { arrowShare } from '../domain/arrow-pan'

const props = defineProps<{
  view: CanvasView
  canvas: Size
  preview?: string
  disabled: boolean
}>()

const map = ref<HTMLElement>()

// The visible part of the document. It is turned when the view is, since the picture here
// always stands upright.
const outline = computed(() => {
  const inverse = props.view.inverse.value
  if (!inverse) return ''
  return visibleCorners(inverse, props.view.size.value)
    .map(({ x, y }) => `${x},${y}`)
    .join(' ')
})

type Drag = {
  pointerId: number
  // The place of the picture, read once because reading it is slow.
  box: DOMRect
  // From the pointer to the middle of the visible area, in document pixels.
  offset: Point
  // How far the middle may go. More than the document only if it was outside before.
  from: Point
  to: Point
}
let drag: Drag | undefined

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value))

// Can be outside the document. Only the middle of the view is limited, so that a view held
// beside its middle still reaches the edge.
function documentPoint(event: PointerEvent, box: DOMRect): Point {
  return {
    x: ((event.clientX - box.left) / (box.width || 1)) * props.canvas.width,
    y: ((event.clientY - box.top) / (box.height || 1)) * props.canvas.height,
  }
}

function down(event: PointerEvent) {
  const { matrix, inverse, size } = props.view
  if (drag || props.disabled || event.button !== 0 || !inverse.value) return
  const box = map.value!.getBoundingClientRect()
  const point = documentPoint(event, box)
  const { width, height } = size.value
  const middle = mapPoint(inverse.value, { x: width / 2, y: height / 2 })
  const pressed = mapPoint(matrix.value!, point)
  const inside =
    pressed.x >= 0 &&
    pressed.y >= 0 &&
    pressed.x <= width &&
    pressed.y <= height
  const target = event.currentTarget as HTMLElement
  if (event.isTrusted) target.setPointerCapture(event.pointerId)
  drag = {
    pointerId: event.pointerId,
    box,
    // Taking hold of the visible area does not move it.
    offset: inside
      ? { x: middle.x - point.x, y: middle.y - point.y }
      : { x: 0, y: 0 },
    from: { x: Math.min(0, middle.x), y: Math.min(0, middle.y) },
    to: {
      x: Math.max(props.canvas.width, middle.x),
      y: Math.max(props.canvas.height, middle.y),
    },
  }
  if (!inside) move(event)
}
function move(event: PointerEvent) {
  if (drag?.pointerId !== event.pointerId) return
  const { box, offset, from, to } = drag
  const point = documentPoint(event, box)
  const middle = {
    x: clamp(point.x + offset.x, from.x, to.x),
    y: clamp(point.y + offset.y, from.y, to.y),
  }
  props.view.change((view, canvas) => centreOn(view, canvas, middle))
}
function up(event: PointerEvent) {
  if (drag?.pointerId === event.pointerId) drag = undefined
}
// The box belongs to the picture as it was.
watch(
  () => [props.canvas.width, props.canvas.height, props.disabled],
  () => (drag = undefined),
)

function key(event: KeyboardEvent) {
  const share = arrowShare(event)
  if (!share) return
  event.preventDefault()
  props.view.panBy(share)
}
</script>

<template>
  <div
    class="navigator-map"
    tabindex="0"
    role="group"
    aria-label="Visible area. The arrow keys move it"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @lostpointercapture="up"
    @keydown="key"
  >
    <div
      ref="map"
      :style="{
        aspectRatio: `${canvas.width} / ${canvas.height}`,
        width: `min(100%, ${(104 * canvas.width) / canvas.height}px)`,
      }"
    >
      <img alt="Canvas preview" :src="preview" draggable="false" />
      <svg
        aria-hidden="true"
        :viewBox="`0 0 ${canvas.width} ${canvas.height}`"
        preserveAspectRatio="none"
      >
        <polygon class="edge" :points="outline" />
        <polygon :points="outline" />
      </svg>
    </div>
  </div>
</template>
