import { onMounted, onUnmounted, ref, shallowRef, watch, type Ref } from 'vue'
import {
  activeDocument,
  busy,
  engine,
  notify,
} from '../../../session/studio-session'
import { penOnly } from '../../../shared/preferences'
import type { Point } from '../../../editor/geometry'
import {
  wheelFactor,
  zoomAt,
  type Matrix,
} from '../../../editor/viewport/view-transform'
import {
  moveTwoFingers,
  startTwoFingers,
  type TwoFingerStart,
} from '../domain/two-finger-gesture'
import { useToolSettings, type Tool } from '../stores/tool-settings-store'
import type { CanvasView } from './use-canvas-view'
import type { Crop } from './use-crop'

const TOUCH_SLOP = 3
const CENTRE: Point = { x: 0, y: 0 }

type Gesture =
  | 'idle'
  // A finger that may still become a stroke or the first of two.
  | 'waiting'
  // Pressed without an effect of its own. A second finger can join it.
  | 'resting'
  | 'stroke'
  | 'pan'
  // Changes the crop frame.
  | 'frame'
  | 'two'
  // After two fingers, nothing happens until all are lifted.
  | 'done'

// Drawing, panning and zooming with the pointer.
export function useCanvasInput(
  viewport: Ref<HTMLElement | undefined>,
  view: CanvasView,
  crop: Crop,
) {
  const settings = useToolSettings()
  const spaceHeld = ref(false)
  const gesture = shallowRef<Gesture>('idle')
  // Every pressed pointer with its latest position, in the order of pressing.
  const pointers = new Map<number, PointerEvent>()
  // The finger as it was pressed, for the start of its stroke.
  let waitingTouch: PointerEvent | undefined
  let fingers:
    | { ids: [number, number]; start: TwoFingerStart; shown: Matrix | null }
    | undefined

  function zoomBy(factor: number, at = CENTRE) {
    view.change((state) => zoomAt(state, factor, at))
  }

  function wheel(event: WheelEvent) {
    view.locate()
    zoomBy(wheelFactor(event, view.size.value.height), view.toScreen(event))
  }

  // Ends whatever is going on. A stroke is kept as far as it was drawn.
  function release() {
    if (gesture.value === 'stroke') engine.value?.end()
    gesture.value = 'idle'
    waitingTouch = fingers = undefined
    const pressed = [...pointers.keys()]
    pointers.clear()
    // A pointer that is still down must be pressed again to draw.
    for (const id of pressed)
      if (viewport.value?.hasPointerCapture(id))
        viewport.value.releasePointerCapture(id)
  }
  // The same when keys may be released without the page noticing.
  function finish() {
    release()
    spaceHeld.value = false
  }

  function down(event: PointerEvent) {
    // 1 is the middle button.
    if (busy.value || event.button > 1) return
    const [first] = pointers.values()
    if (gesture.value === 'stroke' && first?.pointerType !== 'touch') return
    if (event.pointerType === 'pen') release()
    const joins = pointers.size > 0
    // Only fingers work together.
    if (joins && !(isTouch(first) && isTouch(event))) return
    // The arrow keys go on moving the crop frame after it was dragged.
    if (!crop.frame.value) viewport.value!.focus({ preventScroll: true })
    // The browser cannot capture the pointer of a synthetic event.
    if (event.isTrusted) viewport.value!.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, event)
    if (!joins) {
      view.locate()
      startAlone(event)
    } else if (gesture.value !== 'two' && gesture.value !== 'done')
      startPair(first.pointerId, event.pointerId)
  }

  function startAlone(event: PointerEvent) {
    gesture.value = 'resting'
    const { tool } = settings
    if (spaceHeld.value || event.button === 1) gesture.value = 'pan'
    else if (crop.frame.value) {
      // The tools rest while cropping.
      if (crop.press(event)) gesture.value = 'frame'
    } else if (tool === 'hand') gesture.value = 'pan'
    else if (tool === 'zoom')
      zoomBy(event.shiftKey ? 0.8 : 1.25, view.toScreen(event))
    else if (
      !(event.target instanceof HTMLCanvasElement) ||
      (penOnly.value && isTouch(event))
    )
      return
    else if (tool === 'picker') {
      settings.color = engine.value!.pick(event) ?? settings.color
      settings.tool = 'brush'
    }
    // A finger marks the canvas only after moving or lifting, because a second
    // finger may follow. Pens and mice start drawing at once.
    else if (isTouch(event)) {
      waitingTouch = event
      gesture.value = 'waiting'
    } else beginStroke(event)
  }

  function startPair(a: number, b: number) {
    if (gesture.value === 'stroke') engine.value!.end()
    waitingTouch = undefined
    gesture.value = 'two'
    fingers = { ids: [a, b], start: startAt([a, b]), shown: view.matrix.value }
  }
  const pointsOf = ([a, b]: [number, number]): [Point, Point] => [
    view.toScreen(pointers.get(a)!),
    view.toScreen(pointers.get(b)!),
  ]
  const startAt = (ids: [number, number]) =>
    startTwoFingers({ ...activeDocument.value!.view }, pointsOf(ids))

  function beginStroke(event: PointerEvent) {
    waitingTouch = undefined
    const current = engine.value!
    const started = current.begin(event, {
      ...settings.$state,
      opacity: (settings.opacity * settings.flow) / 100,
      eraser: settings.tool === 'eraser',
    })
    gesture.value = started ? 'stroke' : 'resting'
    if (started) return
    // Strokes are refused for other reasons too, but only this one is something
    // the user can fix.
    const layer = current.list().find((l) => l.id === current.activeLayerId())
    if (layer && (!layer.visible || layer.locked))
      notify('Choose a visible, unlocked layer')
  }

  function move(event: PointerEvent) {
    const previous = pointers.get(event.pointerId)
    if (!previous) return
    // The wheel or a key changed the view between two moves, so the fingers go on from
    // where they are.
    if (fingers && fingers.shown !== view.matrix.value)
      fingers.start = startAt(fingers.ids)
    pointers.set(event.pointerId, event)
    if (waitingTouch && distance(event, waitingTouch) >= TOUCH_SLOP)
      beginStroke(waitingTouch)
    if (gesture.value === 'stroke') engine.value!.move(event)
    else if (gesture.value === 'frame') crop.move(event)
    else if (gesture.value === 'pan')
      view.moveBy({
        x: event.clientX - previous.clientX,
        y: event.clientY - previous.clientY,
      })
    else if (fingers) {
      const moved = moveTwoFingers(fingers.start, pointsOf(fingers.ids))
      view.change(() => moved.view)
      fingers.start = moved.start
      fingers.shown = view.matrix.value
    }
  }

  function up(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return
    if (waitingTouch && event.type === 'pointerup') beginStroke(waitingTouch)
    waitingTouch = undefined
    if (gesture.value === 'stroke') engine.value!.end()
    if (fingers && !fingers.ids.includes(event.pointerId)) return
    fingers = undefined
    gesture.value = pointers.size ? 'done' : 'idle'
  }

  function chooseTool(tool: Tool) {
    release()
    settings.chooseTool(tool)
  }

  // The positions of pressed pointers belong to the viewport as it was.
  watch(view.size, release, { flush: 'sync' })
  onMounted(() => window.addEventListener('blur', finish))
  onUnmounted(() => window.removeEventListener('blur', finish))

  return {
    down,
    move,
    up,
    wheel,
    finish,
    zoomBy,
    chooseTool,
    spaceHeld,
    gesture,
    isDrawing: () => gesture.value === 'stroke',
  }
}

const isTouch = (event: PointerEvent) => event.pointerType === 'touch'
const distance = (a: PointerEvent, b: PointerEvent) =>
  Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
