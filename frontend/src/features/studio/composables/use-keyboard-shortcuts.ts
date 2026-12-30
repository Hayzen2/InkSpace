import type { Ref } from 'vue'
import {
  activeDialog,
  busy,
  engine,
  notify,
} from '../../../session/studio-session'
import type { useCanvasInput } from './use-canvas-input'
import { ROTATION_STEP, type CanvasView } from './use-canvas-view'
import { arrowShare } from '../domain/arrow-pan'
import { keyTarget } from '../domain/key-target'
import { useToolSettings, type Tool } from '../stores/tool-settings-store'

const toolKeys: Record<string, Tool> = {
  b: 'brush',
  e: 'eraser',
  i: 'picker',
  h: 'hand',
  p: 'pen',
  z: 'zoom',
}

export function useKeyboardShortcuts(
  input: ReturnType<typeof useCanvasInput>,
  view: CanvasView,
  canvasMode: Ref<boolean>,
  exportFile: () => void,
) {
  const settings = useToolSettings()

  function runCommand(event: KeyboardEvent, key: string) {
    if (!['z', 'y', 's'].includes(key)) return
    event.preventDefault()
    if (key === 's') return exportFile()
    const redo = key === 'y' || event.shiftKey
    const restored = redo ? engine.value!.redo() : engine.value!.undo()
    void restored.catch(notify)
  }

  function down(event: KeyboardEvent) {
    const target = keyTarget(event.target)
    if (
      activeDialog.value ||
      busy.value ||
      target === 'text' ||
      event.isComposing
    )
      return
    const key = event.key.toLowerCase()
    const combined = event.metaKey || event.ctrlKey || event.altKey
    if (key === ' ' && !combined) {
      // Also held on a button: a press on the canvas then pans, and the browser no
      // longer presses the button.
      input.spaceHeld.value = true
      if (target === 'canvas') event.preventDefault()
      return
    }
    if (input.isDrawing()) return
    if (event.metaKey || event.ctrlKey) return runCommand(event, key)
    if (toolKeys[key]) return input.chooseTool(toolKeys[key])
    const share = target === 'canvas' && arrowShare(event)
    if (share) {
      event.preventDefault()
      return view.panBy(share)
    }
    switch (key) {
      case 'f':
        canvasMode.value = !canvasMode.value
        break
      case 'escape':
        canvasMode.value = false
        break
      case '0':
        view.fit()
        break
      case '1':
        view.actualSize()
        break
      case '+':
      case '=':
        input.zoomBy(1.2)
        break
      case '-':
        input.zoomBy(1 / 1.2)
        break
      case '[':
        settings.size = Math.max(1, settings.size - 1)
        break
      case ']':
        settings.size = Math.min(300, settings.size + 1)
        break
      case 'r':
        if (!combined)
          view.turn(event.shiftKey ? -ROTATION_STEP : ROTATION_STEP)
        break
      case 'm':
        if (!combined) view.mirror(event.shiftKey ? 'y' : 'x')
        break
    }
  }
  function up(event: KeyboardEvent) {
    if (event.key === ' ') input.spaceHeld.value = false
  }
  return { down, up }
}
