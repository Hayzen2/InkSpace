import type { Ref } from 'vue'
import {
  activeDialog,
  busy,
  engine,
  notify,
} from '../../../session/studio-session'
import type { useCanvasInput } from './use-canvas-input'
import type { CanvasView } from './use-canvas-view'
import { useToolSettings, type Tool } from '../stores/tool-settings-store'

const toolKeys: Record<string, Tool> = {
  b: 'brush',
  e: 'eraser',
  i: 'picker',
  h: 'hand',
  p: 'pen',
  z: 'zoom',
}

const ROTATION_STEP = 15

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  !!target.closest('input,textarea,[role=combobox],[contenteditable]')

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

  return (event: KeyboardEvent) => {
    if (
      activeDialog.value ||
      busy.value ||
      input.isDrawing() ||
      isTyping(event.target)
    )
      return
    const key = event.key.toLowerCase()
    if (event.metaKey || event.ctrlKey) return runCommand(event, key)
    if (toolKeys[key]) return input.chooseTool(toolKeys[key])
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
        if (!event.altKey)
          view.turn(event.shiftKey ? -ROTATION_STEP : ROTATION_STEP)
        break
      case 'm':
        if (!event.altKey) view.mirror(event.shiftKey ? 'y' : 'x')
        break
    }
  }
}
