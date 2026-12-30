import { loadWasmBrush } from '../../editor/brush/wasm-brush'
import {
  DrawingEngine,
  type EngineOptions,
} from '../../editor/engine/drawing-engine'
import { ENGINE_MISSING_MESSAGE } from '../../session/documents/open-document'
import {
  documentChanged,
  engine,
  memoryChanges,
  notify,
  sessionChanged,
} from '../../session/studio-session'

// Connects a new engine to the studio session. Drawing works at once with Canvas
// 2D; the Rust brush takes over when it has loaded.
export function startEngine(
  canvas: HTMLCanvasElement,
  toDocument: EngineOptions['toDocument'],
  onBrushMode: (mode: 'wasm' | 'canvas') => void,
) {
  let started: DrawingEngine
  try {
    started = new DrawingEngine(canvas, { toDocument })
  } catch (error) {
    // The library keeps working; opening a document repeats this message.
    console.warn('Inkspace drawing engine unavailable.', error)
    notify(ENGINE_MISSING_MESSAGE)
    return
  }
  engine.value = started
  started.onDocumentChange = (_change, document) => documentChanged(document)
  started.onSessionChange = (change, document) => {
    sessionChanged(change, document)
    if (change === 'brush-mode') onBrushMode(started.brushMode())
  }
  started.onNotice = notify
  started.onMemoryChange = () => memoryChanges.value++
  void loadWasmBrush().then((brush) => {
    if (!started.disposed) started.setRasterBrush(brush)
  })
}

export function stopEngine() {
  engine.value?.dispose()
  engine.value = undefined
}
