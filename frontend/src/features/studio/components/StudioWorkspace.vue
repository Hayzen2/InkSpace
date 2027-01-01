<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Brush,
  Download,
  Ellipsis,
  Eraser,
  Hand,
  Layers,
  Maximize,
  Menu,
  Minimize,
  PanelRight,
  Pencil,
  PenTool,
  Pipette,
  Plus,
  Redo2,
  RotateCw,
  Scan,
  Undo2,
  Wind,
  ZoomIn,
  ZoomOut,
} from 'lucide-vue-next'
import {
  activeDialog,
  activeDocument,
  binding,
  busy,
  cloudStatus,
  documentMeta,
  engine,
  revision,
  saveStatus,
  sessionChanges,
} from '../../../session/studio-session'
import { inspectorOnLeft } from '../../../shared/preferences'
import type { WorkspaceDocument } from '../../../session/documents/workspace-document'
import CropBar from './CropBar.vue'
import CropOverlay from './CropOverlay.vue'
import DocumentTabs from './DocumentTabs.vue'
import Inspector from './Inspector.vue'
import { useCanvasInput } from '../composables/use-canvas-input'
import { useCanvasView } from '../composables/use-canvas-view'
import { useCrop } from '../composables/use-crop'
import { useKeyboardShortcuts } from '../composables/use-keyboard-shortcuts'
import { viewText } from '../domain/view-text'
import { moveThroughHistory } from '../move-through-history'
import { startEngine, stopEngine } from '../start-engine'
import { useToolSettings } from '../stores/tool-settings-store'

const props = defineProps<{ visible: boolean; dialogOpen: boolean }>()
const emit = defineEmits<{
  activate: [document: WorkspaceDocument]
  close: [document: WorkspaceDocument]
  export: []
  conflict: []
}>()

const tools = {
  brush: Brush,
  eraser: Eraser,
  picker: Pipette,
  hand: Hand,
  zoom: ZoomIn,
  pen: PenTool,
  pencil: Pencil,
  airbrush: Wind,
}

const settings = useToolSettings()
const viewport = ref<HTMLElement>()
// The engine puts its canvas in here and may exchange it.
const sheet = ref<HTMLElement>()
const tabs = ref<InstanceType<typeof DocumentTabs>>()
const canvasMode = ref(false)
const brushEngine = ref('Canvas 2D')
const view = useCanvasView(viewport, () => {
  // On narrow screens it would hide the new document.
  if (narrow.value) inspectorOpen.value = false
})
const crop = useCrop(
  view,
  () => props.visible,
  () => props.dialogOpen,
)
const cropping = computed(() => !!crop.frame.value)
const input = useCanvasInput(viewport, view, crop)
const shortcuts = useKeyboardShortcuts(input, view, crop, canvasMode, () =>
  emit('export'),
)
// Its bar is hidden in canvas mode.
watch(cropping, (started) => {
  if (started) canvasMode.value = false
})
// The focus is lost when the element that had it is gone.
watch(
  cropping,
  (started) => {
    if (!started && document.activeElement === document.body)
      viewport.value?.focus({ preventScroll: true })
  },
  { flush: 'post' },
)

const cursors: Partial<Record<string, string>> = {
  hand: 'grab',
  zoom: 'zoom-in',
}
const cursor = computed(() => {
  if (input.gesture.value === 'pan') return 'grabbing'
  if (input.spaceHeld.value) return 'grab'
  if (cropping.value) return undefined
  return cursors[settings.tool]
})
const zoom = computed(() => activeDocument.value?.view.zoom ?? 100)
// The sheet has the size of the document, and only the matrix brings it to the screen.
const sheetStyle = computed(() => ({
  width: `${documentMeta.value?.width ?? 0}px`,
  height: `${documentMeta.value?.height ?? 0}px`,
  transform: view.matrix.value ? `matrix(${view.matrix.value})` : undefined,
  '--scale': zoom.value / 100,
  cursor: cursor.value ?? 'crosshair',
}))
const changedView = computed(() =>
  view.state.value ? viewText(view.state.value) : '',
)
const history = computed(() => {
  void revision.value
  void sessionChanges.value
  return {
    canUndo: !cropping.value && engine.value?.canUndo(),
    canRedo: !cropping.value && engine.value?.canRedo(),
  }
})

type PanelName = InstanceType<typeof Inspector>['$props']['panel']
const panel = ref<PanelName>('Layers')
// On narrow screens the inspector covers the canvas, so it starts closed.
const narrowScreen = matchMedia('(max-width: 1050px)')
const narrow = ref(narrowScreen.matches)
const inspectorOpen = ref(!narrow.value)
function updateLayout() {
  narrow.value = narrowScreen.matches
  inspectorOpen.value = !narrow.value
}
function togglePanel(name: PanelName) {
  inspectorOpen.value = !inspectorOpen.value || panel.value !== name
  panel.value = name
}

function onKeydown(event: KeyboardEvent) {
  if (!props.visible) return
  if (event.key === 'Escape' && cropping.value) return crop.cancel()
  if (event.key === 'Escape' && narrow.value) inspectorOpen.value = false
  if (!props.dialogOpen) shortcuts.down(event)
}
onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('keyup', shortcuts.up)
  narrowScreen.addEventListener('change', updateLayout)
  startEngine(sheet.value!, view.toDocument, (mode) => {
    brushEngine.value = mode === 'wasm' ? 'Rust / WASM' : 'Canvas 2D'
  })
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('keyup', shortcuts.up)
  narrowScreen.removeEventListener('change', updateLayout)
  stopEngine()
})
watch(activeDialog, () => input.finish())

defineExpose({
  finish: input.finish,
  startCropping: crop.start,
  focusActiveTab: () => tabs.value?.focusActive(),
})
</script>

<template>
  <main
    class="studio"
    :class="{ focus: canvasMode, flipped: inspectorOnLeft }"
    :aria-busy="busy"
  >
    <header class="appbar">
      <button title="Studio menu" @click="activeDialog = 'Studio menu'">
        <img src="/ink.svg" alt="" /><Menu />
      </button>
      <DocumentTabs
        ref="tabs"
        :visible="visible"
        @activate="emit('activate', $event)"
        @close="emit('close', $event)"
      />
      <button
        class="desktop"
        title="New canvas"
        @click="activeDialog = 'New canvas'"
      >
        <Plus />
      </button>
      <button
        title="Undo"
        :disabled="!history.canUndo"
        @click="moveThroughHistory('undo')"
      >
        <Undo2 /></button
      ><button
        title="Redo"
        :disabled="!history.canRedo"
        @click="moveThroughHistory('redo')"
      >
        <Redo2 />
      </button>
      <button
        title="Canvas mode"
        :disabled="cropping"
        @click="canvasMode = true"
      >
        <Maximize /></button
      ><button
        title="Export artwork"
        class="primary"
        @click="activeDialog = 'Export artwork'"
      >
        <Download /><span class="desktop">Export</span>
      </button>
    </header>
    <CropBar v-if="cropping" :crop="crop" :disabled="busy" />
    <header v-else class="context">
      <button
        title="Colors"
        :aria-expanded="inspectorOpen && panel === 'Colors'"
        @click="togglePanel('Colors')"
      >
        <i :style="{ background: settings.color }" /></button
      ><button
        title="Brushes"
        :aria-expanded="inspectorOpen && panel === 'Brushes'"
        @click="togglePanel('Brushes')"
      >
        <Brush />
      </button>
      <label
        >Size<input
          type="range"
          min="1"
          max="300"
          v-model.number="settings.size"
        /><output>{{ settings.size }}px</output></label
      >
      <label
        >Opacity<input type="range" v-model.number="settings.opacity" /><output
          >{{ settings.opacity }}%</output
        ></label
      >
      <label class="desktop"
        >Smoothing<input
          type="range"
          v-model.number="settings.stabilize"
        /><output>{{ settings.stabilize }}</output></label
      >
      <button
        class="desktop end"
        title="Toggle inspector"
        :aria-pressed="inspectorOpen"
        @click="inspectorOpen = !inspectorOpen"
      >
        <PanelRight />
      </button>
      <button
        class="mobile end"
        title="Layers"
        :aria-expanded="inspectorOpen && panel === 'Layers'"
        @click="togglePanel('Layers')"
      >
        <Layers />
      </button>
    </header>
    <div class="bench">
      <nav class="rail">
        <button
          v-for="(icon, tool) in tools"
          :key="tool"
          :title="tool"
          :aria-pressed="settings.tool === tool"
          @click="input.chooseTool(tool)"
        >
          <component :is="icon" /></button
        ><button title="All tools" @click="activeDialog = 'Tools'">
          <Ellipsis />
        </button>
      </nav>
      <div
        class="viewport"
        ref="viewport"
        tabindex="0"
        role="group"
        aria-label="Canvas. The arrow keys move the view"
        :style="{ cursor }"
        @pointerdown="input.down"
        @pointermove="input.move"
        @pointerup="input.up"
        @lostpointercapture.self="input.up"
        @pointercancel="input.up"
        @mousedown.middle.prevent
        @wheel.prevent="input.wheel"
      >
        <div
          ref="sheet"
          class="sheet"
          role="img"
          aria-label="Artwork"
          :style="sheetStyle"
        />
        <CropOverlay
          v-if="cropping && crop.corners.value"
          :crop="crop"
          :view="view"
          :panning="input.spaceHeld.value || input.gesture.value === 'pan'"
        />
      </div>
      <button
        class="exit"
        v-if="canvasMode"
        title="Exit canvas mode"
        @click="canvasMode = false"
      >
        <Minimize />
      </button>
      <Transition name="slide"
        ><Inspector
          v-if="inspectorOpen && !canvasMode && documentMeta"
          :panel="panel"
          :resizable="!narrow"
          @select="togglePanel"
          @close="inspectorOpen = false"
          :view="view"
          :drawing="input.isDrawing()"
      /></Transition>
    </div>
    <footer class="status">
      <span class="desktop"
        >{{ documentMeta?.width }} × {{ documentMeta?.height }} px ·
        {{ settings.tool }} · {{ brushEngine }}</span
      ><button title="Zoom out" @click="input.zoomBy(0.8)">
        <ZoomOut /></button
      ><button
        class="zoom"
        title="Actual size"
        :disabled="input.isDrawing()"
        @click="view.actualSize"
      >
        <output>{{ Math.round(zoom) }}%</output></button
      ><button title="Zoom in" @click="input.zoomBy(1.25)">
        <ZoomIn /></button
      ><button
        title="Fit canvas"
        :disabled="input.isDrawing()"
        @click="view.fit"
      >
        <Scan /></button
      ><button
        v-if="changedView"
        class="turned"
        title="Reset view"
        :aria-label="changedView + ' Reset view'"
        :disabled="input.isDrawing()"
        @click="view.reset"
      >
        <RotateCw aria-hidden="true" /><span>{{ changedView }}</span></button
      ><span class="end" role="status"
        ><button v-if="binding?.refused" @click="$emit('conflict')">
          {{ saveStatus }}</button
        ><template v-else>{{ saveStatus }}</template></span
      ><button @click="activeDialog = 'Mock cloud'">{{ cloudStatus }}</button>
    </footer>
  </main>
</template>
