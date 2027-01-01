import { computed, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import type { Point, Size } from '../../../editor/geometry'
import {
  fitView,
  invert,
  isCanvasVisible,
  mapPoint,
  mirrorAt,
  shownAngle,
  turnAt,
  viewMatrix,
  zoomTo,
  type ViewState,
} from '../../../editor/viewport/view-transform'
import { activeDocument } from '../../../session/studio-session'
import { shownDegrees } from '../domain/view-text'

type ClientPosition = { clientX: number; clientY: number }

const CENTRE: Point = { x: 0, y: 0 }
// Degrees for one press of a button or key.
export const ROTATION_STEP = 15

// Shows the active document in the viewport. Its matrix places the canvas on the screen,
// and the inverse finds the document under the pointer, so both always agree. Each
// document keeps its own view, and is fitted when it is shown for the first time.
export function useCanvasView(
  viewport: Ref<HTMLElement | undefined>,
  // A document was fitted because it is shown for the first time.
  firstShown: () => void,
) {
  // Nothing is shown while the studio is hidden, and the size is 0 then.
  const size = ref<Size>({ width: 0, height: 0 })
  // Where the viewport begins in the window.
  let origin: Point = { x: 0, y: 0 }

  const matrix = computed(() => {
    const document = activeDocument.value
    const { width, height } = size.value
    return document && width > 0 && height > 0
      ? viewMatrix(document.view, document.meta, size.value)
      : null
  })
  const inverse = computed(() => matrix.value && invert(matrix.value))

  // Reads the layout, so it never runs for a movement of the pointer. The viewport can
  // move without changing its size, as when the inspector changes sides, so gestures
  // start with it.
  function locate() {
    const element = viewport.value
    if (!element) return
    const { left, top } = element.getBoundingClientRect()
    origin = { x: left + element.clientLeft, y: top + element.clientTop }
  }

  // Relative to the middle of the viewport, as the view commands expect it.
  const toScreen = ({ clientX, clientY }: ClientPosition): Point => ({
    x: clientX - origin.x - size.value.width / 2,
    y: clientY - origin.y - size.value.height / 2,
  })
  const toDocument = ({ clientX, clientY }: ClientPosition): Point | null =>
    inverse.value &&
    mapPoint(inverse.value, { x: clientX - origin.x, y: clientY - origin.y })

  function change(next: (view: ViewState, canvas: Size) => ViewState) {
    const document = activeDocument.value
    if (document)
      Object.assign(document.view, next(document.view, document.meta))
  }
  const moveBy = (way: Point) =>
    change((view) => ({ ...view, x: view.x + way.x, y: view.y + way.y }))
  function fit() {
    if (!matrix.value) return
    change((view, canvas) => fitView(view, canvas, size.value))
    activeDocument.value!.view.fitted = true
  }
  const state = computed(() => activeDocument.value?.view)
  const angle = computed(() => (state.value ? shownDegrees(state.value) : 0))
  const turn = (degrees: number) =>
    change((view) => turnAt(view, degrees, CENTRE))
  function reset() {
    change((view) => ({ ...view, rotation: 0, mirrorX: false, mirrorY: false }))
    fit()
  }
  function fitOnce() {
    if (activeDocument.value?.view.fitted !== false || !matrix.value) return
    fit()
    firstShown()
  }
  watch(activeDocument, fitOnce, { flush: 'sync' })
  // A crop can leave a canvas far away from the part that the user looked at.
  watch(
    () => [activeDocument.value, activeDocument.value?.meta] as const,
    ([document, meta], [before, earlier]) => {
      const isResized =
        meta?.width !== earlier?.width || meta?.height !== earlier?.height
      if (!document || document !== before || !isResized || !matrix.value)
        return
      if (!isCanvasVisible(document.view, document.meta, size.value))
        change((view) => ({ ...view, ...CENTRE }))
    },
    { flush: 'sync' },
  )

  const observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect
    size.value = { width, height }
    locate()
    fitOnce()
  })
  onMounted(() => observer.observe(viewport.value!))
  onUnmounted(() => observer.disconnect())

  return {
    matrix,
    inverse,
    size,
    locate,
    toScreen,
    toDocument,
    change,
    state,
    // In degrees, as shown and typed.
    angle,
    fit,
    actualSize: () => change((view) => zoomTo(view, 100, CENTRE)),
    reset,
    // Moves the canvas, in pixels of the screen.
    moveBy,
    // Moves what is visible by a share of the viewport.
    panBy: (share: Point) =>
      moveBy({
        x: -share.x * size.value.width,
        y: -share.y * size.value.height,
      }),
    // Positive degrees turn clockwise, as seen on the screen.
    turn,
    setAngle: (degrees: number) =>
      state.value && turn(degrees - shownAngle(state.value)),
    mirror: (axis: 'x' | 'y') => change((view) => mirrorAt(view, axis, CENTRE)),
  }
}

export type CanvasView = ReturnType<typeof useCanvasView>
