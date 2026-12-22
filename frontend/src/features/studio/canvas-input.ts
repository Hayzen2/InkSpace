import { ref, onMounted, onUnmounted, type Ref } from 'vue'
import { useEditorStore, type Tool } from './tool-settings-store'
import { engine, tell, busy, modal } from '../../session/studio-session'
import { palm } from '../../shared/preferences'

export function useInput(area: Ref<HTMLElement | undefined>) {
  const s = useEditorStore(),
    x = ref(0),
    y = ref(0),
    width = ref(1),
    height = ref(1)
  const pointers = new Map<number, PointerEvent>()
  let drawing: number | undefined
  let pendingTouch: PointerEvent | undefined
  const zoom = (amount: number) =>
    (s.zoom = Math.min(600, Math.max(5, Math.round(amount))))
  function fit() {
    x.value = y.value = 0
    const e = engine.value!
    zoom(
      100 *
        Math.min(
          1,
          (width.value - 48) / e.width,
          (height.value - 48) / e.height,
        ),
    )
  }
  function finish() {
    pendingTouch = undefined
    if (drawing !== undefined) {
      drawing = undefined
      engine.value?.end()
    }
    pointers.clear()
  }
  function down(ev: PointerEvent) {
    if (
      busy.value ||
      (drawing !== undefined &&
        pointers.get(drawing)?.pointerType !== 'touch') ||
      ev.button !== 0
    )
      return
    if (ev.pointerType === 'pen') finish()
    if (
      palm.value &&
      ev.pointerType === 'touch' &&
      s.tool !== 'hand' &&
      s.tool !== 'zoom'
    )
      return
    if (ev.isTrusted) area.value!.setPointerCapture(ev.pointerId)
    pointers.set(ev.pointerId, ev)
    if (pointers.size > 1) {
      pendingTouch = undefined
      if (drawing !== undefined) {
        drawing = undefined
        engine.value!.end()
      }
      return
    }
    if (s.tool === 'zoom') {
      zoom(s.zoom * (ev.shiftKey ? 0.8 : 1.25))
      return
    }
    if (s.tool === 'hand' || !(ev.target instanceof HTMLCanvasElement)) return
    const e = engine.value!
    if (s.tool === 'picker') {
      s.color = e.pick(ev) ?? s.color
      s.tool = 'brush'
      return
    }
    // Wait for movement or release before committing a single-finger mark.
    // Pens and mice still start drawing immediately.
    if (ev.pointerType === 'touch') {
      pendingTouch = ev
      return
    }
    begin(ev)
  }
  function begin(ev: PointerEvent) {
    const e = engine.value!
    if (
      e.begin(ev, {
        ...s.$state,
        opacity: (s.opacity * s.flow) / 100,
        eraser: s.tool === 'eraser',
      })
    )
      drawing = ev.pointerId
    else {
      // A stroke is also refused while an edit is finishing, and one whose
      // first dab failed has already been cut short; only a hidden or locked
      // layer is worth telling the user about.
      const layer = e.list().find((l) => l.id === e.activeLayerId())
      if (layer && (!layer.visible || layer.locked))
        tell('Choose a visible, unlocked layer')
    }
  }
  function move(ev: PointerEvent) {
    const old = pointers.get(ev.pointerId)
    if (!old) return
    pointers.set(ev.pointerId, ev)
    if (pendingTouch?.pointerId === ev.pointerId) {
      if (
        Math.hypot(
          ev.clientX - pendingTouch.clientX,
          ev.clientY - pendingTouch.clientY,
        ) < 3
      )
        return
      begin(pendingTouch)
      pendingTouch = undefined
    }
    if (drawing === ev.pointerId) {
      engine.value!.move(ev)
      return
    }
    const other = Array.from(pointers.values()).find(
      (p) => p.pointerId !== ev.pointerId,
    )
    if (other) {
      const dist = (p: PointerEvent) =>
        Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY)
      zoom((s.zoom * dist(ev)) / Math.max(1, dist(old)))
    }
    if (other || s.tool === 'hand') {
      x.value += (ev.clientX - old.clientX) / (other ? 2 : 1)
      y.value += (ev.clientY - old.clientY) / (other ? 2 : 1)
    }
  }
  function up(ev: PointerEvent) {
    if (pendingTouch?.pointerId === ev.pointerId) {
      if (ev.type === 'pointerup') begin(pendingTouch)
      pendingTouch = undefined
    }
    pointers.delete(ev.pointerId)
    if (ev.pointerId === drawing) {
      drawing = undefined
      engine.value!.end()
    }
  }
  function choose(tool: Tool) {
    finish()
    s.tool = tool
    if (['brush', 'airbrush', 'pencil', 'pen'].includes(tool)) {
      s.hardness = tool === 'airbrush' ? 0 : tool === 'pencil' ? 84 : 100
      s.flow = tool === 'airbrush' ? 9 : tool === 'pencil' ? 36 : 100
      s.size =
        tool === 'pen'
          ? 4
          : tool === 'airbrush'
            ? 96
            : tool === 'pencil'
              ? 8
              : 14
    }
  }
  const observer = new ResizeObserver(([entry]) => {
    finish()
    width.value = entry.contentRect.width
    height.value = entry.contentRect.height
  })
  onMounted(() => {
    observer.observe(area.value!)
    window.addEventListener('blur', finish)
  })
  onUnmounted(() => {
    observer.disconnect()
    window.removeEventListener('blur', finish)
  })
  function shortcuts(
    ev: KeyboardEvent,
    focus: Ref<boolean>,
    exportFile: () => void,
  ) {
    if (
      modal.value ||
      busy.value ||
      drawing !== undefined ||
      (ev.target instanceof HTMLElement &&
        ev.target.closest('input,textarea,[role=combobox],[contenteditable]'))
    )
      return
    const key = ev.key.toLowerCase(),
      ctrl = ev.metaKey || ev.ctrlKey
    if (ctrl) {
      if (!['z', 'y', 's'].includes(key)) return
      ev.preventDefault()
      if (key === 's') exportFile()
      else
        void (
          key === 'y' || ev.shiftKey
            ? engine.value!.redo()
            : engine.value!.undo()
        ).catch(tell)
      return
    }
    const keys: Record<string, Tool> = {
      b: 'brush',
      e: 'eraser',
      i: 'picker',
      h: 'hand',
      p: 'pen',
      z: 'zoom',
    }
    if (keys[key]) choose(keys[key])
    if (key === 'f') focus.value = !focus.value
    if (key === 'escape') focus.value = false
    if (key === '0') fit()
    if (key === '+' || key === '=') zoom(s.zoom * 1.2)
    if (key === '-') zoom(s.zoom / 1.2)
    if (key === '[' || key === ']')
      s.size = Math.max(1, Math.min(300, s.size + (key === ']' ? 1 : -1)))
  }
  return { x, y, down, move, up, finish, fit, zoom, choose, shortcuts }
}
