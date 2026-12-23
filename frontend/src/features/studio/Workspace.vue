<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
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
  Scan,
  Undo2,
  Wind,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-vue-next'
import {
  activeDialog,
  binding,
  busy,
  cloudStatus,
  documentMeta,
  engine,
  notify,
  revision,
  saveStatus,
  sessionChanges,
} from '../../session/studio-session'
import { inspectorOnLeft } from '../../shared/preferences'
import Inspector from './Inspector.vue'
import { useCanvasInput } from './canvas-input'
import { createShortcuts } from './keyboard-shortcuts'
import { startEngine, stopEngine } from './start-engine'
import { useToolSettings } from './tool-settings-store'

const props = defineProps<{
  tabs: { id: string; title: string }[]
  visible: boolean
}>()
const emit = defineEmits<{
  switch: [id: string]
  export: []
  conflict: []
  close: [id: string]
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
const canvas = ref<HTMLCanvasElement>()
const canvasMode = ref(false)
const brushEngine = ref('Canvas 2D')
const input = useCanvasInput(viewport)
const handleShortcut = createShortcuts(input, canvasMode, () => emit('export'))

const cursors: Partial<Record<string, string>> = {
  hand: 'grab',
  zoom: 'zoom-in',
}
const canvasStyle = computed(() => ({
  width: ((documentMeta.value?.width || 1) * settings.zoom) / 100 + 'px',
  transform: `translate(${input.x.value}px,${input.y.value}px)`,
  cursor: cursors[settings.tool] ?? 'crosshair',
}))
const history = computed(() => {
  void revision.value
  void sessionChanges.value
  return {
    canUndo: engine.value?.canUndo(),
    canRedo: engine.value?.canRedo(),
  }
})

const tabStrip = ref<HTMLElement>()
watch(
  () => [documentMeta.value?.id, props.visible, props.tabs.length],
  () =>
    tabStrip.value
      ?.querySelector('.current')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
  { flush: 'post' },
)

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
  if (event.key === 'Escape' && narrow.value) inspectorOpen.value = false
  handleShortcut(event)
}
onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  narrowScreen.addEventListener('change', updateLayout)
  startEngine(canvas.value!, (mode) => {
    brushEngine.value = mode === 'wasm' ? 'Rust / WASM' : 'Canvas 2D'
  })
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  narrowScreen.removeEventListener('change', updateLayout)
  stopEngine()
})
watch(activeDialog, () => input.finish())

defineExpose({
  finish: input.finish,
  async fit() {
    if (narrow.value) inspectorOpen.value = false
    await nextTick()
    // The viewport reports its new size only after the next frame.
    requestAnimationFrame(() => requestAnimationFrame(input.fit))
  },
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
      <nav ref="tabStrip" class="tabs" aria-label="Open documents">
        <div
          v-for="tab in tabs"
          :key="tab.id"
          :class="{ current: tab.id === documentMeta?.id }"
        >
          <button
            @click="emit('switch', tab.id)"
            :title="tab.title"
            :aria-pressed="tab.id === documentMeta?.id"
          >
            <span>{{ tab.title }}</span></button
          ><button
            :aria-label="'Close ' + tab.title"
            class="tab-close"
            :title="'Close ' + tab.title"
            @click="emit('close', tab.id)"
          >
            <X />
          </button>
        </div>
      </nav>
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
        @click="engine?.undo().catch(notify)"
      >
        <Undo2 /></button
      ><button
        title="Redo"
        :disabled="!history.canRedo"
        @click="engine?.redo().catch(notify)"
      >
        <Redo2 />
      </button>
      <button title="Canvas mode" @click="canvasMode = true">
        <Maximize /></button
      ><button
        title="Export artwork"
        class="primary"
        @click="activeDialog = 'Export artwork'"
      >
        <Download /><span class="desktop">Export</span>
      </button>
    </header>
    <header class="context">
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
        @pointerdown="input.down"
        @pointermove="input.move"
        @pointerup="input.up"
        @lostpointercapture.self="input.up"
        @pointercancel="input.up"
        @wheel.prevent="
          input.zoom(settings.zoom * ($event.deltaY > 0 ? 0.9 : 1.1))
        "
      >
        <canvas ref="canvas" aria-label="Artwork" :style="canvasStyle" />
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
          @fit="input.fit"
      /></Transition>
    </div>
    <footer class="status">
      <span class="desktop"
        >{{ documentMeta?.width }} × {{ documentMeta?.height }} px ·
        {{ settings.tool }} · {{ brushEngine }}</span
      ><button title="Zoom out" @click="input.zoom(settings.zoom * 0.8)">
        <ZoomOut /></button
      ><output>{{ settings.zoom }}%</output
      ><button title="Zoom in" @click="input.zoom(settings.zoom * 1.25)">
        <ZoomIn /></button
      ><button title="Fit canvas" @click="input.fit"><Scan /></button
      ><span class="end" role="status"
        ><button v-if="binding?.refused" @click="$emit('conflict')">
          {{ saveStatus }}</button
        ><template v-else>{{ saveStatus }}</template></span
      ><button @click="activeDialog = 'Mock cloud'">{{ cloudStatus }}</button>
    </footer>
  </main>
</template>
