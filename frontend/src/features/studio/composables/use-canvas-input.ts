import { onMounted, onUnmounted, watch, type Ref } from 'vue'
import { busy, engine, notify } from '../../../session/studio-session'
import { penOnly } from '../../../shared/preferences'
import { zoomAt } from '../../../editor/viewport/view-transform'
import { useToolSettings, type Tool } from '../stores/tool-settings-store'
import type { CanvasView } from './use-canvas-view'

const TOUCH_SLOP = 3

// Drawing, panning and zooming with the pointer.
export function useCanvasInput(
  viewport: Ref<HTMLElement | undefined>,
  view: CanvasView,
) {
  const settings = useToolSettings()
  const pointers = new Map<number, PointerEvent>()
  let drawingPointer: number | undefined
  // A finger that may still become a stroke or a pinch.
  let pendingTouch: PointerEvent | undefined

  function zoomBy(factor: number) {
    view.change((state) => zoomAt(state, factor, { x: 0, y: 0 }))
  }

  function endStroke() {
    if (drawingPointer === undefined) return
    drawingPointer = undefined
    engine.value?.end()
  }
  function finish() {
    pendingTouch = undefined
    endStroke()
    const pressed = [...pointers.keys()]
    pointers.clear()
    // A pointer that is still down must be pressed again to draw.
    for (const id of pressed)
      if (viewport.value?.hasPointerCapture(id))
        viewport.value.releasePointerCapture(id)
  }

  function down(event: PointerEvent) {
    const drawingWithoutTouch =
      drawingPointer !== undefined &&
      pointers.get(drawingPointer)?.pointerType !== 'touch'
    if (busy.value || drawingWithoutTouch || event.button !== 0) return
    if (event.pointerType === 'pen') finish()
    const navigating = settings.tool === 'hand' || settings.tool === 'zoom'
    if (penOnly.value && event.pointerType === 'touch' && !navigating) return
    // The browser cannot capture the pointer of a synthetic event.
    if (event.isTrusted) viewport.value!.setPointerCapture(event.pointerId)
    if (!pointers.size) view.locate()
    pointers.set(event.pointerId, event)
    if (pointers.size > 1) {
      pendingTouch = undefined
      endStroke()
      return
    }
    if (settings.tool === 'zoom') {
      zoomBy(event.shiftKey ? 0.8 : 1.25)
      return
    }
    if (
      settings.tool === 'hand' ||
      !(event.target instanceof HTMLCanvasElement)
    )
      return
    if (settings.tool === 'picker') {
      settings.color = engine.value!.pick(event) ?? settings.color
      settings.tool = 'brush'
      return
    }
    // A finger marks the canvas only after moving or lifting, because a second
    // finger may follow. Pens and mice start drawing at once.
    if (event.pointerType === 'touch') pendingTouch = event
    else beginStroke(event)
  }

  function beginStroke(event: PointerEvent) {
    const current = engine.value!
    const started = current.begin(event, {
      ...settings.$state,
      opacity: (settings.opacity * settings.flow) / 100,
      eraser: settings.tool === 'eraser',
    })
    if (started) {
      drawingPointer = event.pointerId
      return
    }
    // Strokes are refused for other reasons too, but only this one is something
    // the user can fix.
    const layer = current.list().find((l) => l.id === current.activeLayerId())
    if (layer && (!layer.visible || layer.locked))
      notify('Choose a visible, unlocked layer')
  }

  function move(event: PointerEvent) {
    const previous = pointers.get(event.pointerId)
    if (!previous) return
    pointers.set(event.pointerId, event)
    if (pendingTouch?.pointerId === event.pointerId) {
      if (distance(event, pendingTouch) < TOUCH_SLOP) return
      beginStroke(pendingTouch)
      pendingTouch = undefined
    }
    if (drawingPointer === event.pointerId) {
      engine.value!.move(event)
      return
    }
    const other = Array.from(pointers.values()).find(
      (p) => p.pointerId !== event.pointerId,
    )
    if (other)
      zoomBy(distance(event, other) / Math.max(1, distance(previous, other)))
    if (!other && settings.tool !== 'hand') return
    // Each of two fingers moves the canvas by half its own distance.
    const divisor = other ? 2 : 1
    view.change((state) => ({
      ...state,
      x: state.x + (event.clientX - previous.clientX) / divisor,
      y: state.y + (event.clientY - previous.clientY) / divisor,
    }))
  }

  function up(event: PointerEvent) {
    if (pendingTouch?.pointerId === event.pointerId) {
      if (event.type === 'pointerup') beginStroke(pendingTouch)
      pendingTouch = undefined
    }
    pointers.delete(event.pointerId)
    if (event.pointerId === drawingPointer) endStroke()
  }

  function chooseTool(tool: Tool) {
    finish()
    settings.chooseTool(tool)
  }

  // The positions of pressed pointers belong to the viewport as it was.
  watch(view.size, finish, { flush: 'sync' })
  onMounted(() => window.addEventListener('blur', finish))
  onUnmounted(() => window.removeEventListener('blur', finish))

  return {
    down,
    move,
    up,
    finish,
    zoomBy,
    chooseTool,
    isDrawing: () => drawingPointer !== undefined,
  }
}

const distance = (a: PointerEvent, b: PointerEvent) =>
  Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
