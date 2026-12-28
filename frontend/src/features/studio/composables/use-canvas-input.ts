import { onMounted, onUnmounted, watch, type Ref } from 'vue'
import {
  activeDocument,
  busy,
  engine,
  notify,
} from '../../../session/studio-session'
import { penOnly } from '../../../shared/preferences'
import { useToolSettings, type Tool } from '../stores/tool-settings-store'

const MIN_ZOOM = 5
const MAX_ZOOM = 600
const FIT_MARGIN = 48
const TOUCH_SLOP = 3

// Drawing, panning and zooming with the pointer. Each document keeps its own zoom and
// position, and is fitted into the viewport when it is shown for the first time.
export function useCanvasInput(
  viewport: Ref<HTMLElement | undefined>,
  // A document was fitted because it is shown for the first time.
  firstShown: () => void,
) {
  const settings = useToolSettings()
  // Nothing is shown while the studio is hidden, and the size is not known then.
  let viewportWidth = 0
  let viewportHeight = 0

  const pointers = new Map<number, PointerEvent>()
  let drawingPointer: number | undefined
  // A finger that may still become a stroke or a pinch.
  let pendingTouch: PointerEvent | undefined

  function zoomTo(percent: number) {
    const view = activeDocument.value?.view
    if (view)
      view.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(percent)))
  }
  function zoomBy(factor: number) {
    zoomTo((activeDocument.value?.view.zoom ?? 100) * factor)
  }
  function fit() {
    const document = activeDocument.value
    if (!document || !viewportWidth) return
    const { view, meta } = document
    view.x = view.y = 0
    view.fitted = true
    zoomTo(
      100 *
        Math.min(
          1,
          (viewportWidth - FIT_MARGIN) / meta.width,
          (viewportHeight - FIT_MARGIN) / meta.height,
        ),
    )
  }
  function fitOnce() {
    if (activeDocument.value?.view.fitted !== false || !viewportWidth) return
    fit()
    firstShown()
  }
  watch(activeDocument, fitOnce, { flush: 'sync' })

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
    const view = activeDocument.value?.view
    if (view && (other || settings.tool === 'hand')) {
      // Each of two fingers moves the canvas by half its own distance.
      const divisor = other ? 2 : 1
      view.x += (event.clientX - previous.clientX) / divisor
      view.y += (event.clientY - previous.clientY) / divisor
    }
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

  const observer = new ResizeObserver(([entry]) => {
    finish()
    viewportWidth = entry.contentRect.width
    viewportHeight = entry.contentRect.height
    fitOnce()
  })
  onMounted(() => {
    observer.observe(viewport.value!)
    window.addEventListener('blur', finish)
  })
  onUnmounted(() => {
    observer.disconnect()
    window.removeEventListener('blur', finish)
  })

  return {
    down,
    move,
    up,
    finish,
    fit,
    zoomBy,
    chooseTool,
    isDrawing: () => drawingPointer !== undefined,
  }
}

const distance = (a: PointerEvent, b: PointerEvent) =>
  Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
