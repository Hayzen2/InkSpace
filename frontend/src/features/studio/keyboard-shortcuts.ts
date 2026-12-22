import type { Ref } from 'vue'
import {
  activeDialog,
  busy,
  engine,
  notify,
} from '../../session/studio-session'
import type { useCanvasInput } from './canvas-input'
import { useToolSettings, type Tool } from './tool-settings-store'

const toolKeys: Record<string, Tool> = {
  b: 'brush',
  e: 'eraser',
  i: 'picker',
  h: 'hand',
  p: 'pen',
  z: 'zoom',
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  !!target.closest('input,textarea,[role=combobox],[contenteditable]')

export function createShortcuts(
  input: ReturnType<typeof useCanvasInput>,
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
        input.fit()
        break
      case '+':
      case '=':
        input.zoom(settings.zoom * 1.2)
        break
      case '-':
        input.zoom(settings.zoom / 1.2)
        break
      case '[':
        settings.size = Math.max(1, settings.size - 1)
        break
      case ']':
        settings.size = Math.min(300, settings.size + 1)
        break
    }
  }
}
