import { computed, shallowRef, watch, type Ref } from 'vue'
import type { Point, Rect, Size } from '../../../editor/geometry'
import { mapPoint } from '../../../editor/viewport/view-transform'
import {
  activeDialog,
  activeDocument,
  busy,
  changeDocument,
} from '../../../session/studio-session'
import {
  arrowStep,
  dragHandle,
  moveFrame,
  targetAt,
  typedFrame,
  type Corners,
  type Handle,
} from '../domain/crop-frame'
import type { CanvasView } from './use-canvas-view'

const FAR = 10

// Chooses a part of the canvas. The frame belongs to the shown document, and nothing is
// changed until it is confirmed.
export function useCrop(
  view: CanvasView,
  visible: () => boolean,
  dialogOpen: () => boolean,
) {
  const frame = shallowRef<Rect | null>(null)
  // The sides at the moment the lock was turned on.
  const ratio = shallowRef<Size | null>(null)
  let drag:
    | { target: Handle | 'move'; start: Rect; from: Point; edge: Point }
    | undefined

  const canvas = () => activeDocument.value!.meta
  const corners = computed((): Corners | null => {
    const matrix = view.matrix.value
    if (!frame.value || !matrix) return null
    const { x, y, width, height } = frame.value
    const at = (x: number, y: number) => mapPoint(matrix, { x, y })
    return [
      at(x, y),
      at(x + width, y),
      at(x + width, y + height),
      at(x, y + height),
    ]
  })
  // The frame never leaves the canvas, so a frame of its size is all of it.
  const isWhole = computed(
    () =>
      !!frame.value &&
      frame.value.width === canvas().width &&
      frame.value.height === canvas().height,
  )

  function start() {
    if (!activeDocument.value || busy.value || frame.value) return
    const { width, height } = canvas()
    frame.value = { x: 0, y: 0, width, height }
  }
  function cancel() {
    frame.value = ratio.value = null
    drag = undefined
  }
  function confirm() {
    if (!frame.value || isWhole.value || busy.value) return
    // After a refusal the frame stays, so the user can go on from it.
    const bounds = frame.value
    if (changeDocument((engine) => engine.changeBounds(bounds, 'crop')))
      cancel()
  }
  function toggleLock() {
    ratio.value = ratio.value || !frame.value ? null : { ...frame.value }
  }
  function type(field: keyof Rect, value: number) {
    if (frame.value && Number.isFinite(value))
      frame.value = typedFrame(frame.value, field, value, canvas(), ratio.value)
  }
  function nudge(key: Parameters<typeof arrowStep>[0], far: boolean) {
    if (!frame.value || !view.inverse.value) return
    const step = arrowStep(key, view.inverse.value)
    const pixels = far ? FAR : 1
    const by = { x: step.x * pixels, y: step.y * pixels }
    frame.value = moveFrame(frame.value, by, canvas())
  }

  function targetUnder(event: PointerEvent) {
    const point = view.toDocument(event)
    if (!corners.value || !point) return null
    const press = mapPoint(view.matrix.value!, point)
    const pointer = event.pointerType as 'touch' | 'mouse' | 'pen'
    return targetAt(corners.value, press, pointer)
  }
  // Whether the press takes hold of the frame.
  function press(event: PointerEvent) {
    const target = targetUnder(event)
    const from = view.toDocument(event)
    if (!target || !from || !frame.value) return false
    const { x, y, width, height } = frame.value
    drag = {
      target,
      start: frame.value,
      from,
      edge: {
        x: target.includes('w') ? x : x + width,
        y: target.includes('n') ? y : y + height,
      },
    }
    return true
  }
  function move(event: PointerEvent) {
    const to = view.toDocument(event)
    if (!drag || !to) return
    const { target, start, from, edge } = drag
    // The distance between pointer and edge stays, so nothing jumps.
    const by = { x: to.x - from.x, y: to.y - from.y }
    frame.value =
      target === 'move'
        ? moveFrame(start, by, canvas())
        : dragHandle(
            start,
            target,
            { x: edge.x + by.x, y: edge.y + by.y },
            canvas(),
            ratio.value,
          )
  }

  watch([activeDialog, activeDocument, visible], cancel, { flush: 'sync' })
  // Only when one opens: the menu starts cropping while it closes.
  watch(dialogOpen, (open) => open && cancel(), { flush: 'sync' })

  return {
    frame: frame as Readonly<Ref<Rect | null>>,
    locked: computed(() => !!ratio.value),
    corners,
    isWhole,
    start,
    cancel,
    confirm,
    toggleLock,
    type,
    nudge,
    targetUnder,
    press,
    move,
  }
}

export type Crop = ReturnType<typeof useCrop>
